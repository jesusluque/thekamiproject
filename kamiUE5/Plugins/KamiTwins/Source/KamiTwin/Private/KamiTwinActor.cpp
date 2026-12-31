// Copyright (c) 2026 jesus luque.
#include "KamiTwinActor.h"
#include "KamiCore.h"
#include "KamiMaterials.h"
#include "KamiPlumes.h"
#include "Internationalization/Regex.h"
#include "KamiStage.h"
#include "KamiTwinLog.h"
#include "Engine/Texture2D.h"
#include "TextureResource.h"
#include "KamiTwinSubsystem.h"
#include "Components/SceneComponent.h"
#include "Components/PrimitiveComponent.h"
#include "Components/PointLightComponent.h"
#include "Components/SpotLightComponent.h"
#include "Misc/Base64.h"
#include "Engine/World.h"
#include "Materials/MaterialInstanceDynamic.h"
#include "ProceduralMeshComponent.h"

#include "nlohmann/json.hpp"

#include UE_INLINE_GENERATED_CPP_BY_NAME(KamiTwinActor)

namespace
{
	/// flexo's material parameters on UsdPreviewSurface -> the plugin surface's scalar names.
	const TCHAR* ScalarFor(const std::string& Param)
	{
		if (Param == "roughness" || Param.empty()) return TEXT("Roughness");
		if (Param == "metallic") return TEXT("Metallic");
		if (Param == "opacity") return TEXT("Opacity");
		return nullptr;   // coat, transmission, thin_film: OpenPBR only
	}

	/// A 4x4 of the door (row-major, column vectors) as a USD row-vector FMatrix.
	FMatrix FromColumns(const nlohmann::json& A)
	{
		FMatrix M;
		for (int32 R = 0; R < 4; ++R)
			for (int32 C = 0; C < 4; ++C)
				M.M[C][R] = A[R * 4 + C].get<double>();
		return M;
	}

	FMatrix FromColumns(const std::array<double, 16>& A)
	{
		FMatrix M;
		for (int32 R = 0; R < 4; ++R)
			for (int32 C = 0; C < 4; ++C)
				M.M[C][R] = A[R * 4 + C];
		return M;
	}
}

namespace
{
	/// What marks a component as a part of the package.
	const FName PartTag(TEXT("KamiPart"));
}

AKamiTwinActor::AKamiTwinActor()
{
	RootComponent = CreateDefaultSubobject<USceneComponent>(TEXT("Root"));
	PrimaryActorTick.bCanEverTick = false;
}

USceneComponent* AKamiTwinActor::ComponentOf(const FString& Path) const
{
	const int32* I = IndexOf.Find(Path);
	return I ? PrimComponents[*I].Get() : nullptr;
}

FString AKamiTwinActor::PathOf(const USceneComponent* Component) const
{
	for (const TPair<FString, int32>& P : IndexOf)
		if (PrimComponents[P.Value].Get() == Component) return P.Key;
	return FString();
}

void AKamiTwinActor::ClearComponents()
{
	// by their mark, not by the list: a duplicate comes with copies of the parts that are in no list
	TInlineComponentArray<USceneComponent*> Parts(this);
	for (USceneComponent* C : Parts)
	{
		if (C->ComponentHasTag(PartTag)) C->DestroyComponent();
	}
	PrimComponents.Reset();
	Materials.Reset();
	IndexOf.Reset();
	ParentOf.Reset();
	OwnVisible.Reset();
	RestUsd.Reset();
	MaterialOf.Reset();
	ScaleFill.Reset();
	FramebufferTarget.Reset();
	FramebufferTexture = nullptr;
	FramebufferMaterial = nullptr;
	FramebufferFrames = -1;
	FramebufferValue = 0.0;
	ScreenTexture = nullptr;
	ScreenCard = nullptr;
	ScreenSig.Empty();
	DropSmoke();
}

namespace
{
	/** Whether a ray from P along D crosses the triangles an odd number of times. */
	bool OddCrossings(const TArray<FVector>& Pos, const TArray<int32>& Tri, const FVector& P, const FVector& D)
	{
		int32 Crossings = 0;
		for (int32 T = 0; T + 2 < Tri.Num(); T += 3)
		{
			if (!Pos.IsValidIndex(Tri[T]) || !Pos.IsValidIndex(Tri[T + 1]) || !Pos.IsValidIndex(Tri[T + 2])) continue;
			const FVector A = Pos[Tri[T]], B = Pos[Tri[T + 1]], C = Pos[Tri[T + 2]];
			// Moller-Trumbore
			const FVector E1 = B - A, E2 = C - A, H = FVector::CrossProduct(D, E2);
			const double Det = FVector::DotProduct(E1, H);
			if (FMath::Abs(Det) < 1.0e-12) continue;
			const double F = 1.0 / Det;
			const FVector S = P - A;
			const double U = F * FVector::DotProduct(S, H);
			if (U < 0.0 || U > 1.0) continue;
			const FVector Q = FVector::CrossProduct(S, E1);
			const double V = F * FVector::DotProduct(D, Q);
			if (V < 0.0 || U + V > 1.0) continue;
			if (F * FVector::DotProduct(E2, Q) > 0.0) ++Crossings;
		}
		return (Crossings & 1) != 0;
	}

	/** Whether a point (the mesh's own frame, cm) is inside the closed triangle mesh: odd crossings along six
	 *  directions off the axes, all of them (an open shell, a lamp shade, is crossed once one way and not at all
	 *  through its opening). */
	bool LightInside(const TArray<FVector>& Pos, const TArray<int32>& Tri, const FVector& P)
	{
		static const FVector Dirs[] = {FVector(0.5774, 0.5771, 0.5779), FVector(-0.5772, -0.5776, -0.5774),
			FVector(0.8165, -0.4081, 0.4083), FVector(-0.4084, 0.8164, -0.4080), FVector(0.4082, 0.4083, -0.8165),
			FVector(-0.7071, 0.0012, 0.7071)};
		for (const FVector& D : Dirs)
			if (!OddCrossings(Pos, Tri, P, D.GetSafeNormal())) return false;
		return true;
	}
}

void AKamiTwinActor::Build(const FKamiStageData& Stage)
{
	ClearComponents();
	MetersPerUnit = Stage.MetersPerUnit;
	for (const FKamiMaterialData& M : Stage.Materials)
	{
		UMaterialInstanceDynamic* Mid = UMaterialInstanceDynamic::Create(KamiMaterials::Base(!M.OpacityTexture.IsEmpty() ? KamiMaterials::Masked : M.Opacity < 0.999f ? KamiMaterials::Translucent : KamiMaterials::Opaque), this);
		Mid->SetVectorParameterValue(TEXT("BaseColor"), M.BaseColor);
		Mid->SetVectorParameterValue(TEXT("Emissive"), M.Emissive * EmissiveScale);
		Mid->SetScalarParameterValue(TEXT("Metallic"), M.Metallic);
		Mid->SetScalarParameterValue(TEXT("Roughness"), M.Roughness);
		Mid->SetScalarParameterValue(TEXT("Opacity"), M.Opacity);
		if (UTexture2D* T = KamiMaterials::Texture(M.BaseColorTexture)) Mid->SetTextureParameterValue(TEXT("BaseColorTex"), T);
		if (UTexture2D* T = KamiMaterials::Texture(M.OpacityTexture)) Mid->SetTextureParameterValue(TEXT("OpacityTex"), T);
		if (UTexture2D* T = KamiMaterials::Texture(M.EmissiveTexture)) Mid->SetTextureParameterValue(TEXT("EmissiveTex"), T);
		const int32 Index = Materials.Add(Mid);
		MaterialOf.Add(M.Path, Index);
		if (!M.PreviewShader.IsEmpty()) MaterialOf.Add(M.PreviewShader, Index);
	}
	UMaterialInterface* Plain = KamiMaterials::Base(KamiMaterials::Opaque);
	for (const FKamiPrimData& P : Stage.Prims)
	{
		USceneComponent* Parent = P.Parent == INDEX_NONE ? GetRootComponent() : PrimComponents[P.Parent].Get();
		const FName Name = MakeUniqueObjectName(this, P.bMesh ? UProceduralMeshComponent::StaticClass() : USceneComponent::StaticClass(),
			FName(*FPaths::GetCleanFilename(P.Path)));
		USceneComponent* C = nullptr;
		if (P.bMesh)
		{
			UProceduralMeshComponent* Mesh = NewObject<UProceduralMeshComponent>(this, Name, RF_Transient);
			Mesh->bUseAsyncCooking = true;
			const TArray<FLinearColor> NoColours;
			const TArray<FProcMeshTangent> NoTangents;
			Mesh->CreateMeshSection_LinearColor(0, P.Positions, P.Triangles, P.Normals, P.UVs, NoColours, NoTangents, false);
			if (P.Material != INDEX_NONE)
			{
				Mesh->SetMaterial(0, Materials[P.Material]);
				const FKamiMaterialData& MD = Stage.Materials[P.Material];
				UE_LOG(LogKamiTwin, Verbose, TEXT("%s: %s base %s tex '%s' emissive tex '%s'"), *P.Path, *MD.Path, *MD.BaseColor.ToString(), *MD.BaseColorTexture, *MD.EmissiveTexture);
			}
			else
			{
				UMaterialInstanceDynamic* Mid = UMaterialInstanceDynamic::Create(Plain, this);
				Mid->SetVectorParameterValue(TEXT("BaseColor"), P.DisplayColor);
				Mesh->SetMaterial(0, Mid);
			}
			C = Mesh;
		}
		else if (P.bLight)
		{
			// The object's lamp (a `light` effect's target): an Unreal light where flexo's SphereLight is, moving
			// with its body, in lumens (the effect sets them every frame), off until then.
			UPointLightComponent* L = nullptr;
			if (P.LightCone > 0.f && P.LightCone < 89.f)
			{
				USpotLightComponent* Spot = NewObject<USpotLightComponent>(this, Name, RF_Transient);
				Spot->SetOuterConeAngle(P.LightCone);
				Spot->SetInnerConeAngle(P.LightCone * 0.8f);
				L = Spot;
			}
			else
			{
				L = NewObject<UPointLightComponent>(this, Name, RF_Transient);
			}
			L->SetMobility(EComponentMobility::Movable);
			L->IntensityUnits = ELightUnits::Lumens;
			L->Intensity = 0.f;
			L->SetLightColor(P.LightColor, false);
			L->SourceRadius = P.LightRadius;
			if (P.LightKelvin > 0.f)
			{
				// The lamp's correlated colour temperature (flexo SPEC 0.9.0); inputs:color then stays white.
				L->bUseTemperature = true;
				L->Temperature = FMath::Clamp(P.LightKelvin, 1700.f, 12000.f);
				L->SetLightColor(FLinearColor::White, false);
			}
			L->SetCastShadows(true);
			C = L;
		}
		else
		{
			C = NewObject<USceneComponent>(this, Name, RF_Transient);
		}
		C->ComponentTags.Add(PartTag);
		C->SetupAttachment(Parent);
		C->SetRelativeTransform(P.Local);
		// USD's lights shine down their -Z; Unreal's spot along its +X.
		if (P.bLight && Cast<USpotLightComponent>(C)) C->AddLocalRotation(FRotator(-90.f, 0.f, 0.f));
		C->RegisterComponent();
		const int32 Index = PrimComponents.Add(C);
		IndexOf.Add(P.Path, Index);
		ParentOf.Add(P.Parent);
		OwnVisible.Add(P.bVisible);
		RestUsd.Add(P.LocalUsd);
	}
	UpdateVisibility();
	// What must not shadow a lamp: its emitter (fab:role "light": the bulb), glass (fab:role "glass": a diffuser
	// or a lens lets the light through; flexo's UsdPreviewSurface carries it opaque) and a part the light's point is
	// inside (ray parity on the part's own triangles). Shades, reflectors and rings around it do shadow: they shape
	// the beam, as in flexo's renders.
	Shadowless.Reset();
	TArray<FVector> Lamps;
	for (const TObjectPtr<USceneComponent>& LC : PrimComponents)
		if (const UPointLightComponent* L = Cast<UPointLightComponent>(LC.Get())) Lamps.Add(L->GetComponentLocation());
	for (int32 MI = 0; Lamps.Num() && MI < PrimComponents.Num() && MI < Stage.Prims.Num(); ++MI)
	{
		UProceduralMeshComponent* M = Cast<UProceduralMeshComponent>(PrimComponents[MI].Get());
		if (!M) continue;
		const FKamiPrimData& P = Stage.Prims[MI];
		bool bClear = P.Role == TEXT("light") || P.Role == TEXT("glass");
		for (int32 K = 0; !bClear && K < Lamps.Num(); ++K)
			bClear = M->Bounds.GetBox().IsInsideOrOn(Lamps[K]) &&
				LightInside(P.Positions, P.Triangles, M->GetComponentTransform().InverseTransformPosition(Lamps[K]));
		if (bClear) { M->SetCastShadow(false); Shadowless.Add(FPaths::GetCleanFilename(P.Path)); }
	}
	UE_LOG(LogKamiTwin, Display, TEXT("%s: lamps not shadowed by %s"), *GetName(), *FString::Join(Shadowless, TEXT(", ")));
}

void AKamiTwinActor::UpdateVisibility()
{
	TArray<bool> Shown;
	Shown.SetNum(PrimComponents.Num());
	TArray<bool> Drawn;
	Drawn.SetNum(PrimComponents.Num());
	for (int32 I = 0; I < PrimComponents.Num(); ++I)   // parents come first
	{
		Shown[I] = OwnVisible[I] && (ParentOf[I] == INDEX_NONE || Shown[ParentOf[I]]);
		Drawn[I] = Shown[I] && !Replaced.Contains(I) && (ParentOf[I] == INDEX_NONE || Drawn[ParentOf[I]]);
		if (USceneComponent* C = PrimComponents[I])
		{
			if (C->IsVisible() != Drawn[I]) C->SetVisibility(Drawn[I], false);
		}
	}
	ShownNow = MoveTemp(Shown);
}

void AKamiTwinActor::ApplyFrame(const FString& FrameJson)
{
	UKamiTwinSubsystem* Twins = GetWorld() ? GetWorld()->GetSubsystem<UKamiTwinSubsystem>() : nullptr;
	const kami::Twin* Twin = Twins ? Twins->TwinOf(TwinId) : nullptr;
	if (!Twin) return;
	const nlohmann::json Frame = nlohmann::json::parse(TCHAR_TO_UTF8(*FrameJson), nullptr, false);
	if (!Frame.is_object()) return;
	const nlohmann::json Effects = Frame.value("effects", nlohmann::json::object());
	const nlohmann::json Lights = Frame.value("lights", nlohmann::json::object());
	const nlohmann::json Emulator = Frame.value("emulator", nlohmann::json());
	bool bVisibilityChanged = false;
	const auto Show = [&](const std::string& Target, bool bOn) {
		if (const int32* I = IndexOf.Find(UTF8_TO_TCHAR(Target.c_str())))
		{
			if (OwnVisible[*I] != bOn) { OwnVisible[*I] = bOn; bVisibilityChanged = true; }
		}
	};
	for (const kami::Effect& E : Twin->effects)
	{
		if (E.kind == "joint" || E.targets.empty()) continue;
		const nlohmann::json& Vj = Effects.contains(E.name) ? Effects[E.name] : nlohmann::json(0.0);
		const double V = Vj.is_number() ? Vj.get<double>() : 0.0;
		const FLinearColor Scaled(float(E.colour[0] * V), float(E.colour[1] * V), float(E.colour[2] * V));
		if (E.kind == "light")
		{
			// The lumens kami_twin.mjs gives the effect (its lumen state, or its value in flexo's watts).
			const double Lm = Lights.contains(E.name) && Lights[E.name].is_number() ? Lights[E.name].get<double>() * LightScale : 0.0;
			for (const std::string& T : E.targets)
			{
				const int32* I = IndexOf.Find(UTF8_TO_TCHAR(T.c_str()));
				UPointLightComponent* L = I ? Cast<UPointLightComponent>(PrimComponents[*I].Get()) : nullptr;
				if (!L || FMath::IsNearlyEqual(L->Intensity, float(Lm), 1.0e-3f)) continue;
				L->SetIntensity(float(Lm));
				// Out to where it gives half a lux (cd = lm / 4 pi), 2 to 20 m.
				L->SetAttenuationRadius(float(FMath::Clamp(FMath::Sqrt(FMath::Max(Lm, 1.0) / (4.0 * UE_DOUBLE_PI) / 0.5) * 100.0, 200.0, 2000.0)));
			}
			continue;
		}
		if (E.kind == "emulator_framebuffer")
		{
			// The emulated LCD: shown while the core runs and the effect's value is above 0 (the texture comes
			// with ApplyFramebuffer).
			const bool bOn = Emulator.is_object() && !Emulator.value("blank", true) && V > 0.0;
			for (const std::string& T : E.targets) Show(T, bOn);
			FramebufferTarget = UTF8_TO_TCHAR(E.targets[0].c_str());
			continue;
		}
		if (E.kind == "visibility")
		{
			for (const std::string& T : E.targets) Show(T, V > 0.5);
			for (const std::string& T : E.follow) Show(T, V > 0.5);
			continue;
		}
		if (E.kind == "scale")
		{
			const double S = FMath::Max(V, 1.0e-4);
			FMatrix Fill = FMatrix::Identity;   // OpenUSD rows: grows along z from its base
			Fill.M[2][2] = S;
			Fill.M[3][2] = E.scaleBase * (1.0 - S);
			const int32* I = IndexOf.Find(UTF8_TO_TCHAR(E.targets[0].c_str()));
			if (I && PrimComponents[*I])
			{
				PrimComponents[*I]->SetRelativeTransform(KamiStage::ToUnreal(Fill * RestUsd[*I], MetersPerUnit));
			}
			continue;
		}
		for (const std::string& Target : E.targets)
		{
			const int32* M = MaterialOf.Find(UTF8_TO_TCHAR(Target.c_str()));
			if (!M) continue;
			UMaterialInstanceDynamic* Mid = Materials[*M];
			if (E.kind == "emissive_texture" && !ScreenSig.IsEmpty() && ScreenTarget == UTF8_TO_TCHAR(Target.c_str())) continue;   // the picture's own light
			if (E.kind == "emissive" || E.kind == "emissive_texture")
			{
				const FLinearColor C = E.kind == "emissive" ? Scaled : FLinearColor(float(V), float(V), float(V));
				Mid->SetVectorParameterValue(TEXT("Emissive"), C * EmissiveScale);
			}
			else if (E.kind == "color")
			{
				Mid->SetVectorParameterValue(TEXT("BaseColor"), Scaled);
			}
			else if (E.kind == "material_param")
			{
				if (const TCHAR* Name = ScalarFor(E.parameter)) Mid->SetScalarParameterValue(Name, float(V));
			}
		}
	}
	const std::string Air = Frame.contains("plumes") && Frame["plumes"].is_array() ? Frame["plumes"].dump() : std::string();
	if (bPlumes != (bMovingSmoke && !Air.empty()))
	{
		if (bPlumes) DropSmoke();
		else FindPlumes(Air);
		bVisibilityChanged = true;
	}
	if (bVisibilityChanged) UpdateVisibility();
	// The bodies: pose x rest, rest being what the stage authored.
	if (Frame.contains("bodies") && Frame["bodies"].is_object())
	{
		const nlohmann::json& Bodies = Frame["bodies"];
		for (size_t B = 0; B < Twin->bodies.size() && B < Twin->bodyRest.size(); ++B)
		{
			const std::string& Path = Twin->bodies[B];
			const std::string Name = Path.substr(Path.rfind('/') + 1);
			const auto Found = Bodies.find(Name);
			if (Found == Bodies.end() || !Found->is_array() || Found->size() != 16) continue;
			const int32* I = IndexOf.Find(UTF8_TO_TCHAR(Path.c_str()));
			if (!I || !PrimComponents[*I]) continue;
			// Column vectors: local = pose . rest; rows: rest^T . pose^T.
			const FMatrix Local = FromColumns(Twin->bodyRest[B]) * FromColumns(*Found);
			PrimComponents[*I]->SetRelativeTransform(KamiStage::ToUnreal(Local, MetersPerUnit));
		}
	}
	if (bPlumes) UpdatePlumes(Frame.value("t", 0.0), Air);
}

void AKamiTwinActor::DropSmoke()
{
	Plumes.Reset();
	Replaced.Reset();
	bPlumes = false;
	if (AActor* A = Smoke.Get()) A->Destroy();
	Smoke = nullptr;
}

/** The sources of smoke and steam the door names (kami web's core/plume_sources.js), measured on their shapes as built. */
void AKamiTwinActor::FindPlumes(const std::string& Json)
{
	bPlumes = true;
	for (const nlohmann::json& S : nlohmann::json::parse(Json, nullptr, false))
	{
		TSharedPtr<FKamiPlume> P = MakeShared<FKamiPlume>();
		P->Name = UTF8_TO_TCHAR(S.value("name", std::string()).c_str());
		P->bSteam = S.value("kind", std::string()) == "steam";
		TArray<int32> From;
		if (S.contains("shapes"))
		{
			for (const nlohmann::json& T : S["shapes"])
				if (const int32* I = IndexOf.Find(UTF8_TO_TCHAR(T.get<std::string>().c_str()))) From.Add(*I);
			P->Shapes = From;
		}
		else
		{
			const FRegexPattern Part(UTF8_TO_TCHAR(S.value("part", std::string()).c_str()));
			for (const TPair<FString, int32>& X : IndexOf)
				if (X.Key.Contains(TEXT("/Bodies/")) && FRegexMatcher(Part, FPaths::GetCleanFilename(X.Key)).FindNext()) From.Add(X.Value);
		}
		if (From.Num() == 0 || !PrimComponents[From[0]]) continue;
		// Of several wisps, the first says where; of parts, all of them.
		TArray<FVector> Points;
		for (int32 K = 0; K < (P->Shapes.Num() ? 1 : From.Num()); ++K)
			for (const TObjectPtr<USceneComponent>& C : PrimComponents)
			{
				UProceduralMeshComponent* Mesh = Cast<UProceduralMeshComponent>(C.Get());
				const FProcMeshSection* M = Mesh && (Mesh == PrimComponents[From[K]] || Mesh->IsAttachedTo(PrimComponents[From[K]])) ? Mesh->GetProcMeshSection(0) : nullptr;
				if (!M) continue;
				const FTransform& W = Mesh->GetComponentTransform();
				for (int32 V = 0; V < M->ProcVertexBuffer.Num(); V += FMath::Max(1, M->ProcVertexBuffer.Num() >> 10)) Points.Add(W.TransformPosition(M->ProcVertexBuffer[V].Position));
			}
		if (!P->Measure(Points)) continue;
		if (P->Shapes.Num() == 0)
		{
			const FBox B(Points);
			P->Pos = FVector(B.GetCenter().X, B.GetCenter().Y, B.Max.Z + 1.0);
			P->bJet = false;
		}
		if (S.contains("r")) P->Radius = S["r"].get<double>();
		if (S.contains("W")) P->Width = S["W"].get<double>();
		if (S.contains("flat") && S["flat"].get<double>() != 1.0) P->bJet = false;
		P->Node = PrimComponents[From[0]];
		const FTransform& W = P->Node->GetComponentTransform();
		P->Pos = W.InverseTransformPosition(P->Pos);
		P->Dir = W.InverseTransformVectorNoScale(P->Dir);
		for (const int32 I : P->Shapes) Replaced.Add(I);
		UE_LOG(LogKamiTwin, Display, TEXT("%s: %s moves, %.0f mm wide at the source, %.2f m of air"), *TwinId, *P->Name, P->Radius * 2000.0, P->Width);
		Plumes.Add(P);
	}
}

void AKamiTwinActor::UpdatePlumes(double T, const std::string& Json)
{
	const nlohmann::json All = nlohmann::json::parse(Json, nullptr, false);
	for (int32 I = 0; I < Plumes.Num(); ++I)
	{
		FKamiPlume& P = *Plumes[I];
		double Power = 0.0;
		for (const int32 S : P.Shapes) if (ShownNow.IsValidIndex(S) && ShownNow[S]) Power = 1.0;
		for (const nlohmann::json& S : All)
			if (S.contains("power") && P.Name == UTF8_TO_TCHAR(S.value("name", std::string()).c_str())) Power = S["power"].get<double>();
		if (!Smoke.IsValid())
		{
			if (Power <= 0.0 || !GetWorld()) continue;
			FActorSpawnParameters Params;
			Params.ObjectFlags = RF_Transient;
			Params.OverrideLevel = GetLevel();
			Params.bNoFail = true;
#if WITH_EDITOR
			Params.bHideFromSceneOutliner = true;
			Params.bTemporaryEditorActor = true;
#endif
			AActor* A = GetWorld()->SpawnActor<AActor>(AActor::StaticClass(), FTransform::Identity, Params);
			if (!A) return;
			USceneComponent* Root = NewObject<USceneComponent>(A, TEXT("Root"), RF_Transient);
			A->SetRootComponent(Root);
			Root->RegisterComponent();
			Smoke = A;
		}
		P.Update(Smoke.Get(), T, Power, I + 1);
	}
}

/** RGB bytes, rows from the top, into a texture of that size (made again when the size changes). */
static void PutPixels(TObjectPtr<UTexture2D>& Texture, const TArray<uint8>& Rgb, int32 W, int32 H, TextureFilter Filter)
{
	if (!Texture || Texture->GetSizeX() != W || Texture->GetSizeY() != H)
	{
		Texture = UTexture2D::CreateTransient(W, H, PF_B8G8R8A8);
		Texture->Filter = Filter;
		Texture->SRGB = true;
		Texture->AddressX = TA_Clamp;
		Texture->AddressY = TA_Clamp;
	}
	FTexture2DMipMap& Mip = Texture->GetPlatformData()->Mips[0];
	uint8* Dst = static_cast<uint8*>(Mip.BulkData.Lock(LOCK_READ_WRITE));
	for (int32 I = 0; I < W * H; ++I)
	{
		Dst[4 * I] = Rgb[3 * I + 2];
		Dst[4 * I + 1] = Rgb[3 * I + 1];
		Dst[4 * I + 2] = Rgb[3 * I];
		Dst[4 * I + 3] = 255;
	}
	Mip.BulkData.Unlock();
	Texture->UpdateResource();
}

FBox AKamiTwinActor::DrawnBox(const FString& Part) const
{
	const USceneComponent* Top = nullptr;
	if (!Part.IsEmpty())
	{
		for (const TPair<FString, int32>& P : IndexOf)
			if ((P.Key.Contains(TEXT("/Bodies/")) || P.Key.Contains(TEXT("/Env/"))) && P.Key.EndsWith(TEXT("/") + Part)) { Top = PrimComponents[P.Value].Get(); break; }
		if (!Top) return FBox(ForceInit);
	}
	FBox B(ForceInit);
	for (const TObjectPtr<USceneComponent>& C : PrimComponents)
	{
		UProceduralMeshComponent* Mesh = Cast<UProceduralMeshComponent>(C.Get());
		if (!Mesh || !Mesh->IsVisible() || (Top && Mesh != Top && !Mesh->IsAttachedTo(Top))) continue;
		const FProcMeshSection* S = Mesh->GetProcMeshSection(0);
		if (!S) continue;
		const FTransform& T = Mesh->GetComponentTransform();
		for (const FProcMeshVertex& V : S->ProcVertexBuffer) B += T.TransformPosition(V.Position);
	}
	return B;
}

void AKamiTwinActor::FlattenScreen(UMaterialInterface* Mid)
{
	// The picture lies flat across the tube's face, left to right as seen from the front, up along Z (kami web's planarUV).
	for (const TObjectPtr<USceneComponent>& C : PrimComponents)
	{
		UProceduralMeshComponent* Mesh = Cast<UProceduralMeshComponent>(C.Get());
		FProcMeshSection* S = Mesh && Mesh->GetMaterial(0) == Mid ? Mesh->GetProcMeshSection(0) : nullptr;
		if (!S || S->ProcVertexBuffer.IsEmpty()) continue;
		FBox B(ForceInit);
		for (const FProcMeshVertex& V : S->ProcVertexBuffer) B += V.Position;
		const FVector Size = B.GetSize();
		const int32 Thin = Size.X <= Size.Y && Size.X <= Size.Z ? 0 : Size.Y <= Size.Z ? 1 : 2;
		const int32 Up = Thin == 2 ? 1 : 2, Right = 3 - Thin - Up;
		FVector Axis = FVector::ZeroVector;
		Axis[Right] = 1.0;
		const FTransform ToActor = Mesh->GetComponentTransform().GetRelativeTransform(GetActorTransform());
		const bool bFlip = ToActor.TransformVectorNoScale(Axis).X < 0.0;
		TArray<FVector> Pos, Nor;
		TArray<FVector2D> Uv;
		for (const FProcMeshVertex& V : S->ProcVertexBuffer)
		{
			const double U = (V.Position[Right] - B.Min[Right]) / FMath::Max(Size[Right], 1.0e-9), W = (V.Position[Up] - B.Min[Up]) / FMath::Max(Size[Up], 1.0e-9);
			Pos.Add(V.Position);
			Nor.Add(V.Normal);
			Uv.Add(FVector2D(bFlip ? 1.0 - U : U, Up == 2 ? 1.0 - W : W));          // Unreal's Y is USD's, mirrored
		}
		Mesh->UpdateMeshSection_LinearColor(0, Pos, Nor, Uv, TArray<FLinearColor>(), TArray<FProcMeshTangent>());
	}
}

void AKamiTwinActor::ApplyScreen(const FString& Json)
{
	const nlohmann::json F = nlohmann::json::parse(TCHAR_TO_UTF8(*Json), nullptr, false);
	if (!F.is_object() || F.value("unchanged", false)) return;
	if (!F.value("on", false))
	{
		const int32* Was = ScreenSig.IsEmpty() ? nullptr : MaterialOf.Find(ScreenTarget);
		if (Was && ScreenCard) Materials[*Was]->SetTextureParameterValue(TEXT("EmissiveTex"), ScreenCard);
		ScreenSig.Empty();
		return;
	}
	const int32 W = F.value("width", 0), H = F.value("height", 0);
	TArray<uint8> Rgb;
	if (W <= 0 || H <= 0 || !F.contains("rgb") || !FBase64::Decode(UTF8_TO_TCHAR(F["rgb"].get<std::string>().c_str()), Rgb) || Rgb.Num() != W * H * 3) return;
	ScreenTarget = UTF8_TO_TCHAR(F.value("target", std::string()).c_str());
	const int32* M = MaterialOf.Find(ScreenTarget);
	if (!M) return;
	UMaterialInstanceDynamic* Mid = Materials[*M];
	if (!ScreenCard)
	{
		UTexture* Card = nullptr;
		Mid->GetTextureParameterValue(FHashedMaterialParameterInfo(TEXT("EmissiveTex")), Card);
		ScreenCard = Card;
	}
	if (ScreenSig.IsEmpty()) FlattenScreen(Mid);
	ScreenSig = UTF8_TO_TCHAR(F.value("sig", std::string("-")).c_str());
	PutPixels(ScreenTexture, Rgb, W, H, TF_Bilinear);
	Mid->SetTextureParameterValue(TEXT("EmissiveTex"), ScreenTexture);
	Mid->SetVectorParameterValue(TEXT("Emissive"), FLinearColor(2.2f, 2.2f, 2.2f) * EmissiveScale);
}

void AKamiTwinActor::ApplyFramebuffer(const FString& Json)
{
	const nlohmann::json F = nlohmann::json::parse(TCHAR_TO_UTF8(*Json), nullptr, false);
	if (!F.is_object() || F.value("blank", true) || F.value("unchanged", false) || !F.contains("rgb") || !F["rgb"].is_string()) return;
	const int32 W = F.value("width", 160), H = F.value("height", 144);
	TArray<uint8> Rgb;
	if (W <= 0 || H <= 0 || !FBase64::Decode(UTF8_TO_TCHAR(F["rgb"].get<std::string>().c_str()), Rgb) || Rgb.Num() != W * H * 3) return;
	FramebufferFrames = F.value("frames", int64(-1));
	FramebufferValue = F.value("value", 0.0);
	PutPixels(FramebufferTexture, Rgb, W, H, TF_Nearest);           // the LCD's own pixels
	const int32* I = IndexOf.Find(FramebufferTarget);
	UProceduralMeshComponent* Screen = I ? Cast<UProceduralMeshComponent>(PrimComponents[*I].Get()) : nullptr;
	if (!Screen) return;
	if (!FramebufferMaterial)
	{
		// A reflective STN LCD (no backlight): the picture as its colour, with a little of it emitted so that it
		// reads in a dim room.
		FramebufferMaterial = UMaterialInstanceDynamic::Create(KamiMaterials::Base(KamiMaterials::Opaque), this);
		FramebufferMaterial->SetVectorParameterValue(TEXT("BaseColor"), FLinearColor::White);
		FramebufferMaterial->SetVectorParameterValue(TEXT("Emissive"), FLinearColor(0.35f, 0.35f, 0.35f) * EmissiveScale);
		FramebufferMaterial->SetScalarParameterValue(TEXT("Metallic"), 0.f);
		FramebufferMaterial->SetScalarParameterValue(TEXT("Roughness"), 0.35f);
		Screen->SetMaterial(0, FramebufferMaterial);
	}
	FramebufferMaterial->SetTextureParameterValue(TEXT("BaseColorTex"), FramebufferTexture);
	FramebufferMaterial->SetTextureParameterValue(TEXT("EmissiveTex"), FramebufferTexture);
}

TMulticastDelegate<void(const FString&)> AKamiTwinActor::Problem;

void AKamiTwinActor::Open()
{
	if (bOpening) return;
	TGuardValue<bool> Guard(bOpening, true);
	Close();
	if (Package.FilePath.IsEmpty()) return;
	UKamiTwinSubsystem* Twins = GetWorld() ? GetWorld()->GetSubsystem<UKamiTwinSubsystem>() : nullptr;
	if (!Twins) return;
	FString Error;
	if (!Twins->OpenFor(this, FPaths::ConvertRelativePathToFull(Package.FilePath), Error))
	{
		const FString Id = FPaths::GetBaseFilename(Package.FilePath);
		const AKamiTwinActor* Other = Twins->ActorOf(Id);
		const bool bTwice = Other && Other != this;
		Status = bTwice ? FString::Printf(TEXT("%s is in this level already: a level holds one of each object"), *Id) : Error;
		UE_LOG(LogKamiTwin, Warning, TEXT("%s: %s"), *GetName(), *Error);
		if (bTwice && GetWorld()->WorldType == EWorldType::Editor) Problem.Broadcast(Status);
	}
	else
	{
		Status = TEXT("open");
	}
}

void AKamiTwinActor::Close()
{
	if (!TwinId.IsEmpty())
	{
		if (UKamiTwinSubsystem* Twins = GetWorld() ? GetWorld()->GetSubsystem<UKamiTwinSubsystem>() : nullptr)
		{
			Twins->CloseTwin(TwinId);
		}
		TwinId.Reset();
	}
	ClearComponents();
}

void AKamiTwinActor::PostRegisterAllComponents()
{
	Super::PostRegisterAllComponents();
	UWorld* World = GetWorld();
	if (TwinId.IsEmpty() && !Package.FilePath.IsEmpty() && World && !IsTemplate() && !HasAnyFlags(RF_ClassDefaultObject) &&
		World->WorldType != EWorldType::EditorPreview && World->WorldType != EWorldType::Inactive)
	{
		UKamiTwinSubsystem* Twins = World->GetSubsystem<UKamiTwinSubsystem>();
		if (Twins && World->WorldType == EWorldType::Editor && !IsRunningCommandlet())
		{
			if (bOpening) return;
			Status = TEXT("opening");
			Twins->OpenSoon(this);
		}
		else Open();          // a game, a render: there from its first frame
	}
}

void AKamiTwinActor::Destroyed()
{
	Close();
	Super::Destroyed();
}

void AKamiTwinActor::EndPlay(const EEndPlayReason::Type Reason)
{
	Close();
	Super::EndPlay(Reason);
}

#if WITH_EDITOR
void AKamiTwinActor::PostEditChangeProperty(FPropertyChangedEvent& Event)
{
	Super::PostEditChangeProperty(Event);
	if (Event.GetPropertyName() == GET_MEMBER_NAME_CHECKED(FFilePath, FilePath) ||
		Event.GetPropertyName() == GET_MEMBER_NAME_CHECKED(AKamiTwinActor, Package))
	{
		Open();
	}
}

void AKamiTwinActor::PostEditUndo()
{
	Super::PostEditUndo();
	if (!IsValid(this))          // the undo of placing it
	{
		Close();
		return;
	}
	UWorld* World = GetWorld();
	UKamiTwinSubsystem* Twins = World ? World->GetSubsystem<UKamiTwinSubsystem>() : nullptr;
	if (Twins && TwinId.IsEmpty() && !Package.FilePath.IsEmpty()) Twins->OpenSoon(this);
}
#endif

bool AKamiTwinActor::PrimBounds(const FString& Prim, FBox& Out) const
{
	Out = FBox(ForceInit);
	for (const TPair<FString, int32>& P : IndexOf)
	{
		const FString& Path = P.Key;
		const bool bUnder = Path == Prim || Path.StartsWith(Prim + TEXT("/")) || Path.EndsWith(Prim) ||
			Path.Contains(Prim + TEXT("/")) || Path.Contains(TEXT("/") + Prim + TEXT("/"));
		if (!bUnder || !PrimComponents.IsValidIndex(P.Value)) continue;
		if (const UPrimitiveComponent* C = Cast<UPrimitiveComponent>(PrimComponents[P.Value].Get()))
		{
			if (C->IsVisible()) Out += C->Bounds.GetBox();
		}
	}
	return Out.IsValid != 0;
}
