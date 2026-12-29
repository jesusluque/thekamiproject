// Copyright (c) 2026 jesus luque.
#include "KamiTwinSubsystem.h"
#include "KamiCore.h"
#include "KamiStage.h"
#include "KamiTwinActor.h"
#include "KamiTwinLog.h"
#include "KamiTwinModule.h"
#include "KamiTwinSettings.h"
#include "Misc/FileHelper.h"
#include "Misc/Paths.h"
#include "KamiView.h"
#include "AssetCompilingManager.h"
#include "ShaderCompiler.h"
#include "Components/SceneComponent.h"
#include "Engine/World.h"
#include "GameFramework/PlayerController.h"
#include "Camera/PlayerCameraManager.h"
#include "HAL/PlatformTime.h"

#include "nlohmann/json.hpp"

#include UE_INLINE_GENERATED_CPP_BY_NAME(KamiTwinSubsystem)

namespace
{
	std::string Utf8(const FString& S) { return std::string(TCHAR_TO_UTF8(*S)); }
	FString Tstr(const std::string& S) { return FString(UTF8_TO_TCHAR(S.c_str())); }
}

UKamiTwinSubsystem::UKamiTwinSubsystem() = default;
UKamiTwinSubsystem::~UKamiTwinSubsystem() = default;

void UKamiTwinSubsystem::Deinitialize()
{
	Player.Reset();
	Actors.Reset();
	Super::Deinitialize();
}

TStatId UKamiTwinSubsystem::GetStatId() const
{
	RETURN_QUICK_DECLARE_CYCLE_STAT(UKamiTwinSubsystem, STATGROUP_Tickables);
}

double UKamiTwinSubsystem::Fps() const
{
	if (Player && !Player->objects.empty()) return Player->objects.begin()->second.fps;
	return 30.0;
}

bool UKamiTwinSubsystem::Call(const FString& Method, const FString& ArgumentsJson, FString& Result)
{
	if (!Player || !Player->host)
	{
		Result = TEXT("no twin is open");
		return false;
	}
	TGuardValue<bool> Guard(bInCall, true);
	const kami::Result<std::string> R = Player->call(Utf8(Method), Utf8(ArgumentsJson.IsEmpty() ? TEXT("{}") : ArgumentsJson));
	Result = R ? Tstr(R.value) : Tstr(R.error);
	// What moved the clock or a control shows at once.
	static const TSet<FString> Reads = {TEXT("card"), TEXT("panel"), TEXT("sockets"), TEXT("twin_ports"), TEXT("twin_links")};
	if (R && !Reads.Contains(Method) && Method != TEXT("frame") && Method != TEXT("list_objects") && Method != TEXT("manifest") && Method != TEXT("resource"))
	{
		RefreshAll();
	}
	return R.ok;
}

bool UKamiTwinSubsystem::SceneLine(const FString& FirstId, const FString& Line, double Settle, FString& Result)
{
	if (!Player || !Player->host)
	{
		Result = TEXT("no twin is open");
		return false;
	}
	TGuardValue<bool> Guard(bInCall, true);
	const kami::Result<std::string> R = kami::sceneLine(*Player, Utf8(FirstId), Utf8(Line), Settle);
	Result = R ? Tstr(R.value) : Tstr(R.error);
	if (R) RefreshAll();
	return R.ok;
}

bool UKamiTwinSubsystem::OpenFor(AKamiTwinActor* Actor, const FString& File, FString& Error)
{
	const double Start = FPlatformTime::Seconds();
	FKamiStageData Stage;
	if (!KamiStage::Read(File, Stage, Error)) return false;
	const double Read = FPlatformTime::Seconds();
	if (!Player)
	{
		Player = MakeUnique<kami::Player>();
		Player->scriptDir = Utf8(FKamiTwinModule::ScriptDir());
	}
	const kami::Result<std::string> Opened = Player->open(Utf8(File));
	if (!Opened)
	{
		Error = Tstr(Opened.error);
		return false;
	}
	const FString Id = Tstr(Player->last);
	Actor->TwinId = Id;
	Actors.Add(Id, Actor);
	KamiView::EnsureStudio(GetWorld());
	Actor->Build(Stage);
	FAssetCompilingManager::Get().FinishAllCompilation();
	if (GShaderCompilingManager) GShaderCompilingManager->FinishAllCompilation();
	Show(Actor, Id, Opened.value);
	UE_LOG(LogKamiTwin, Display, TEXT("%s open: %d prims, %d materials (stage %.2f s, twin %.2f s)"), *Id, Stage.Prims.Num(),
		Stage.Materials.Num(), Read - Start, FPlatformTime::Seconds() - Read);
	return true;
}

void UKamiTwinSubsystem::CloseTwin(const FString& Id)
{
	Actors.Remove(Id);
	if (Player && Player->objects.count(Utf8(Id)))
	{
		const kami::Result<std::string> R = Player->close(Utf8(Id));
		if (!R) UE_LOG(LogKamiTwin, Warning, TEXT("close %s: %s"), *Id, *Tstr(R.error));
	}
}

AKamiTwinActor* UKamiTwinSubsystem::SpawnTwin(const FString& File, FVector Location, float Yaw, FString& Error)
{
	UWorld* World = GetWorld();
	if (!World)
	{
		Error = TEXT("no world");
		return nullptr;
	}
	FActorSpawnParameters Params;
	Params.SpawnCollisionHandlingOverride = ESpawnActorCollisionHandlingMethod::AlwaysSpawn;
	AKamiTwinActor* Actor = World->SpawnActor<AKamiTwinActor>(Location, FRotator(0.f, Yaw, 0.f), Params);
	if (!Actor)
	{
		Error = TEXT("could not spawn");
		return nullptr;
	}
	Actor->Package.FilePath = File;
	Actor->Open();
	if (Actor->TwinId.IsEmpty())
	{
		Error = Actor->Status;
		Actor->Destroy();
		return nullptr;
	}
#if WITH_EDITOR
	Actor->SetActorLabel(Actor->TwinId);
#endif
	return Actor;
}

FString UKamiTwinSubsystem::PackageFile(const FString& Id)
{
	return GetDefault<UKamiTwinSettings>()->Packages() / Id / (Id + TEXT(".usda"));
}

TArray<FString> UKamiTwinSubsystem::FlowMissing(const FString& File) const
{
	TArray<FString> Missing;
	FString Text;
	if (!FFileHelper::LoadFileToString(Text, *File)) return Missing;
	const kami::Result<std::string> Nodes = kami::flowNodes(Utf8(Text));
	if (!Nodes) return Missing;
	for (const nlohmann::json& N : nlohmann::json::parse(Nodes.value))
	{
		const FString Id = Tstr(N["pkg"].get<std::string>());
		if (!FPaths::FileExists(PackageFile(Id))) Missing.AddUnique(Id);
	}
	return Missing;
}

bool UKamiTwinSubsystem::PlayFlow(const FString& File, FVector Origin, FString& Error)
{
	FString Text;
	if (!FFileHelper::LoadFileToString(Text, *File))
	{
		Error = TEXT("cannot read ") + File;
		return false;
	}
	const TArray<FString> Missing = FlowMissing(File);
	if (Missing.Num())
	{
		Error = TEXT("not in the packages folder: ") + FString::Join(Missing, TEXT(", "));
		return false;
	}
	if (!Player)
	{
		Player = MakeUnique<kami::Player>();
		Player->scriptDir = Utf8(FKamiTwinModule::ScriptDir());
	}
	const kami::Result<std::string> Nodes = kami::flowNodes(Utf8(Text));
	const kami::Result<std::string> Scene = Nodes
		? kami::flowScene(*Player, Utf8(Text), Utf8(FPaths::GetCleanFilename(File)), Utf8(GetDefault<UKamiTwinSettings>()->Packages())) : Nodes;
	if (!Scene)
	{
		Error = Tstr(Scene.error);
		return false;
	}
	const nlohmann::json Placed = nlohmann::json::parse(Scene.value);
	for (const nlohmann::json& O : Placed["objects"])
	{
		const FString Id = Tstr(O["package"].get<std::string>());
		if (ActorOf(Id)) continue;
		const nlohmann::json& P = O["position"];
		if (!SpawnTwin(PackageFile(Id), Origin + FVector(P[0].get<double>() * 100.0, -P[1].get<double>() * 100.0, P[2].get<double>() * 100.0), 0.f, Error)) return false;
	}
	if (!Call(TEXT("flow_start"), Tstr("{\"nodes\":" + Nodes.value + "}"), Error)) return false;
	Error.Reset();
	Accum = 0.0;
	bLive = true;
	return true;
}

FString UKamiTwinSubsystem::ControlOf(const USceneComponent* Part, FString& Id) const
{
	const AKamiTwinActor* Actor = Part ? Cast<AKamiTwinActor>(Part->GetOwner()) : nullptr;
	const kami::Twin* Twin = Actor ? TwinOf(Actor->TwinId) : nullptr;
	if (!Twin) return FString();
	Id = Actor->TwinId;
	const std::string Path = Utf8(Actor->PathOf(Part)), Bodies = Twin->root + "/Bodies/";
	if (Path.rfind(Bodies, 0) != 0) return FString();
	const auto BodyOf = [&Bodies](const std::string& P) {
		return P.rfind(Bodies, 0) == 0 ? P.substr(Bodies.size(), P.find('/', Bodies.size()) - Bodies.size()) : std::string();
	};
	const std::string Body = BodyOf(Path);
	// The part itself, or what hangs from it, first; then whatever its body carries.
	for (const kami::Control& C : Twin->controls)
		if (!C.part.empty() && (Path == C.part || Path.rfind(C.part + "/", 0) == 0)) return Tstr(C.id);
	for (const kami::Control& C : Twin->controls)
	{
		if (BodyOf(C.part) == Body) return Tstr(C.id);
		for (const kami::Joint& J : Twin->joints)
			if (!C.joint.empty() && C.joint.size() > J.name.size() && C.joint.substr(C.joint.rfind('/') + 1) == J.name && BodyOf(J.body1) == Body) return Tstr(C.id);
	}
	return FString();
}

void UKamiTwinSubsystem::Show(AKamiTwinActor* Actor, const FString& Id, const std::string& FrameJson)
{
	Actor->ApplyFrame(Tstr(FrameJson));
	// An emulated SoC (twin:emulator): its LCD, when the core has run a frame the screen does not show yet.
	if (FrameJson.find("\"emulator\":{") == std::string::npos || !Player || !Player->host) return;
	nlohmann::json Args = {{"object", Utf8(Id)}};
	if (Actor->FramebufferFrames >= 0)
	{
		Args["since"] = Actor->FramebufferFrames;
		Args["value"] = Actor->FramebufferValue;
	}
	const kami::Result<std::string> Fb = Player->call("framebuffer", Args.dump());
	if (Fb) Actor->ApplyFramebuffer(Tstr(Fb.value));
	else UE_LOG(LogKamiTwin, Warning, TEXT("framebuffer %s: %s"), *Id, *Tstr(Fb.error));
}

void UKamiTwinSubsystem::RefreshAll()
{
	if (!Player || !Player->host) return;
	for (auto It = Actors.CreateIterator(); It; ++It)
	{
		AKamiTwinActor* Actor = It.Value().Get();
		if (!Actor)
		{
			It.RemoveCurrent();
			continue;
		}
		const nlohmann::json Args = {{"object", Utf8(It.Key())}, {"light", true}};
		const kami::Result<std::string> Frame = Player->call("frame", Args.dump());
		if (Frame) Show(Actor, It.Key(), Frame.value);
	}
}

void UKamiTwinSubsystem::Tick(float DeltaTime)
{
	// In a game (PIE, a Movie Render Queue render, -game) the studio follows the camera that shows the world.
	UWorld* World = GetWorld();
	if (World && World->IsGameWorld() && Actors.Num() > 0)
	{
		const APlayerController* PC = World->GetFirstPlayerController();
		if (const APlayerCameraManager* Cam = PC ? PC->PlayerCameraManager.Get() : nullptr)
		{
			FBox Box(ForceInit);
			for (const TPair<FString, TWeakObjectPtr<AKamiTwinActor>>& A : Actors)
				if (A.Value.IsValid()) Box += A.Value->GetComponentsBoundingBox(true);
			const FVector Eye = Cam->GetCameraLocation();
			if (Box.IsValid && !Eye.Equals(StudioEye, 0.1))
			{
				StudioEye = Eye;
				KamiView::AimStudio(World, Eye, Box.GetCenter(), FRotationMatrix(Cam->GetCameraRotation()).GetUnitAxis(EAxis::Y));
			}
		}
	}
	if (!bLive || bInCall || !Player || !Player->host || Actors.Num() == 0) return;
	// A sequence holds the clock while it evaluates (it seeks each frame; two quiet frames give it back).
	if (SequenceKeys.Num() > 0 && GFrameCounter <= SequenceFrame + 2) { Accum = 0.0; return; }
	const double Rate = Fps();
	Accum += FMath::Min(double(DeltaTime), 0.25) * Speed;
	const int64 Frames = int64(FMath::FloorToDouble(Accum * Rate));
	if (Frames <= 0) return;
	Accum -= double(Frames) / Rate;
	const kami::Result<std::string> Stepped = Player->call("step", nlohmann::json{{"frames", Frames}}.dump());
	if (!Stepped)
	{
		UE_LOG(LogKamiTwin, Warning, TEXT("step: %s"), *Tstr(Stepped.error));
		bLive = false;
		return;
	}
	RefreshAll();
}

bool UKamiTwinSubsystem::Sequence(const FString& Id, double Seconds, const FString& KeysJson, double SnapshotSeconds)
{
	if (!Player || !Player->host || bInCall) return false;
	SequenceKeys.Add(Id, KeysJson);
	SequenceFrame = GFrameCounter;
	nlohmann::json Objects = nlohmann::json::object();
	TArray<FString> Ids;
	SequenceKeys.GetKeys(Ids);
	Ids.Sort();
	for (const FString& K : Ids)
	{
		nlohmann::json Keys = nlohmann::json::parse(TCHAR_TO_UTF8(*SequenceKeys[K]), nullptr, false);
		Objects[TCHAR_TO_UTF8(*K)] = Keys.is_object() ? Keys : nlohmann::json::object();
	}
	const kami::Result<std::string> Sought = Player->call("sequence",
		nlohmann::json{{"t", Seconds}, {"objects", Objects}, {"snapshot", SnapshotSeconds}}.dump());
	if (!Sought)
	{
		UE_LOG(LogKamiTwin, Warning, TEXT("sequence: %s"), *Tstr(Sought.error));
		return false;
	}
	RefreshAll();
	return true;
}

void UKamiTwinSubsystem::EndSequence(const FString& Id)
{
	SequenceKeys.Remove(Id);
}

TArray<FString> UKamiTwinSubsystem::TwinIds() const
{
	TArray<FString> Ids;
	if (Player)
	{
		for (const auto& Pair : Player->objects) Ids.Add(Tstr(Pair.first));
	}
	return Ids;
}

AKamiTwinActor* UKamiTwinSubsystem::ActorOf(const FString& Id) const
{
	const TWeakObjectPtr<AKamiTwinActor>* A = Actors.Find(Id);
	return A ? A->Get() : nullptr;
}

const kami::Twin* UKamiTwinSubsystem::TwinOf(const FString& Id) const
{
	if (!Player) return nullptr;
	const auto Found = Player->objects.find(Utf8(Id));
	return Found == Player->objects.end() ? nullptr : &Found->second;
}
