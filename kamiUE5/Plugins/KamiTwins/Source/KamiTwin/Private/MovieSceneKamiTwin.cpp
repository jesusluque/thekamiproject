// Copyright (c) 2026 jesus luque.
#include "MovieSceneKamiTwin.h"
#include "KamiTwinActor.h"
#include "KamiTwinLog.h"
#include "KamiTwinSubsystem.h"
#include "MovieScene.h"
#include "Channels/MovieSceneChannelProxy.h"
#include "EntitySystem/MovieSceneSharedPlaybackState.h"
#include "Engine/World.h"
#include "nlohmann/json.hpp"
#include UE_INLINE_GENERATED_CPP_BY_NAME(MovieSceneKamiTwin)

#define LOCTEXT_NAMESPACE "KamiTwin"

UMovieSceneKamiTwinSection::UMovieSceneKamiTwinSection(const FObjectInitializer& Init)
	: Super(Init)
{
	bRequiresRangedHook = true;
	bRequiresTriggerHooks = false;
	EvalOptions.CompletionMode = EMovieSceneCompletionMode::KeepState;
	ChannelProxyType = EMovieSceneChannelProxyType::Dynamic;
	bSupportsInfiniteRange = true;
}

EMovieSceneChannelProxyType UMovieSceneKamiTwinSection::CacheChannelProxy()
{
	FMovieSceneChannelProxyData Data;
	for (int32 I = 0; I < FloatChannels.Num(); ++I)
	{
#if WITH_EDITOR
		const FName Id = FloatControls.IsValidIndex(I) ? FloatControls[I] : FName(*FString::Printf(TEXT("float%d"), I));
		FMovieSceneChannelMetaData Meta(Id, FText::FromName(Id));
		Meta.SortOrder = I;
		Data.Add(FloatChannels[I], Meta, TMovieSceneExternalValue<float>());
#else
		Data.Add(FloatChannels[I]);
#endif
	}
	for (int32 I = 0; I < BoolChannels.Num(); ++I)
	{
#if WITH_EDITOR
		const FName Id = BoolControls.IsValidIndex(I) ? BoolControls[I] : FName(*FString::Printf(TEXT("bool%d"), I));
		FMovieSceneChannelMetaData Meta(Id, FText::FromName(Id));
		Meta.SortOrder = FloatChannels.Num() + I;
		Data.Add(BoolChannels[I], Meta, TMovieSceneExternalValue<bool>());
#else
		Data.Add(BoolChannels[I]);
#endif
	}
	ChannelProxy = MakeShared<FMovieSceneChannelProxy>(MoveTemp(Data));
	return EMovieSceneChannelProxyType::Dynamic;
}

void UMovieSceneKamiTwinSection::PostEditImport()
{
	Super::PostEditImport();
	InvalidateChannelProxy();
}

void UMovieSceneKamiTwinSection::PostLoad()
{
	Super::PostLoad();
	InvalidateChannelProxy();
}

#if WITH_EDITOR
void UMovieSceneKamiTwinSection::PostEditChangeProperty(FPropertyChangedEvent& Event)
{
	Super::PostEditChangeProperty(Event);
	InvalidateChannelProxy();
}
#endif

bool UMovieSceneKamiTwinSection::SetupControls(AKamiTwinActor* Twin)
{
	UKamiTwinSubsystem* Sub = Twin && Twin->GetWorld() ? Twin->GetWorld()->GetSubsystem<UKamiTwinSubsystem>() : nullptr;
	if (!Sub || Twin->TwinId.IsEmpty()) return false;
	FString Out;
	const nlohmann::json Args = {{"object", TCHAR_TO_UTF8(*Twin->TwinId)}, {"name", "list_controls"}, {"arguments", nlohmann::json::object()}};
	if (!Sub->Call(TEXT("tool"), UTF8_TO_TCHAR(Args.dump().c_str()), Out)) return false;
	const nlohmann::json Answer = nlohmann::json::parse(TCHAR_TO_UTF8(*Out), nullptr, false);
	if (!Answer.is_object() || !Answer.contains("controls")) return false;
	Modify();
	for (const nlohmann::json& C : Answer["controls"])
	{
		const FName Id(UTF8_TO_TCHAR(C.value("id", std::string()).c_str()));
		const std::string Kind = C.value("kind", std::string());
		const double Default = C.contains("default") && C["default"].is_number() ? C["default"].get<double>() : 0.0;
		if (Id.IsNone()) continue;
		if (Kind == "toggle" || Kind == "button")
		{
			if (BoolControls.Contains(Id)) continue;
			BoolControls.Add(Id);
			BoolChannels.AddDefaulted_GetRef().SetDefault(Default != 0.0);
		}
		else
		{
			if (FloatControls.Contains(Id)) continue;
			FloatControls.Add(Id);
			FloatChannels.AddDefaulted_GetRef().SetDefault(float(Default));
		}
	}
	InvalidateChannelProxy();
	return true;
}

double UMovieSceneKamiTwinSection::TwinSeconds(FFrameTime Time, FFrameRate Resolution) const
{
	const FFrameNumber Start = HasStartFrame() ? GetInclusiveStartFrame() : FFrameNumber(0);
	return Resolution.AsSeconds(Time - Start) * double(TimeScale) + double(TimeOffset);
}

FString UMovieSceneKamiTwinSection::KeysJson(double Fps) const
{
	if (KeysFor == GetSignature() && !KeysCache.IsEmpty()) return KeysCache;
	const UMovieScene* Scene = GetTypedOuter<UMovieScene>();
	const FFrameRate Res = Scene ? Scene->GetTickResolution() : FFrameRate(24000, 1);
	const FFrameNumber Start = HasStartFrame() ? GetInclusiveStartFrame() : FFrameNumber(0);
	const FFrameNumber End = HasEndFrame() ? GetExclusiveEndFrame() : FFrameNumber(TNumericLimits<int32>::Max());
	nlohmann::json Keys = nlohmann::json::object();
	auto Times = [&](TArrayView<const FFrameNumber> K, bool bSampled)
	{
		TArray<FFrameNumber> T;
		for (int32 I = 0; I < K.Num(); ++I)
		{
			T.Add(K[I]);
			if (!bSampled || I + 1 >= K.Num()) continue;
			// the curve's shape between two keys, at the twin's rate
			const double Step = Res.AsDecimal() / FMath::Max(Fps * FMath::Max(double(TimeScale), 1e-3), 1.0);
			for (double F = K[I].Value + Step; F < K[I + 1].Value; F += Step) T.Add(FFrameNumber(int32(F)));
		}
		return T;
	};
	for (int32 I = 0; I < FloatChannels.Num() && I < FloatControls.Num(); ++I)
	{
		const FMovieSceneFloatChannel& C = FloatChannels[I];
		if (C.GetNumKeys() == 0) continue;
		nlohmann::json A = nlohmann::json::array();
		for (const FFrameNumber F : Times(C.GetTimes(), true))
		{
			if (F < Start || F >= End) continue;
			float V = 0.f;
			if (C.Evaluate(FFrameTime(F), V)) A.push_back({TwinSeconds(FFrameTime(F), Res), V});
		}
		if (!A.empty()) Keys[TCHAR_TO_UTF8(*FloatControls[I].ToString())] = A;
	}
	for (int32 I = 0; I < BoolChannels.Num() && I < BoolControls.Num(); ++I)
	{
		const FMovieSceneBoolChannel& C = BoolChannels[I];
		if (C.GetNumKeys() == 0) continue;
		nlohmann::json A = nlohmann::json::array();
		bool Was = false, bFirst = true;
		for (const FFrameNumber F : C.GetTimes())
		{
			if (F < Start || F >= End) continue;
			bool V = false;
			if (!C.Evaluate(FFrameTime(F), V)) continue;
			const double T = TwinSeconds(FFrameTime(F), Res);
			// held until the key: kami interpolates toggles and buttons as steps, but say so at the key itself
			if (!bFirst) A.push_back({FMath::Max(T - 1e-4, 0.0), Was ? 1 : 0});
			A.push_back({T, V ? 1 : 0});
			Was = V;
			bFirst = false;
		}
		if (!A.empty()) Keys[TCHAR_TO_UTF8(*BoolControls[I].ToString())] = A;
	}
	KeysCache = UTF8_TO_TCHAR(Keys.dump().c_str());
	KeysFor = GetSignature();
	return KeysCache;
}

void UMovieSceneKamiTwinSection::Seek(TSharedRef<FSharedPlaybackState> SharedPlaybackState, const UE::MovieScene::FEvaluationHookParams& Params, bool bEnd) const
{
	for (TWeakObjectPtr<> Weak : SharedPlaybackState->FindBoundObjects(Params.ObjectBindingID, Params.SequenceID))
	{
		AKamiTwinActor* Twin = Cast<AKamiTwinActor>(Weak.Get());
		UWorld* World = Twin ? Twin->GetWorld() : nullptr;
		UKamiTwinSubsystem* Sub = World ? World->GetSubsystem<UKamiTwinSubsystem>() : nullptr;
		if (Sub && !bEnd) Sub->OpenNow(Twin);
		if (!Sub || Twin->TwinId.IsEmpty()) continue;
		if (bEnd)
		{
			Sub->EndSequence(Twin->TwinId);
			continue;
		}
		const double T = TwinSeconds(Params.Context.GetTime(), Params.Context.GetFrameRate());
		Sub->Sequence(Twin->TwinId, T, KeysJson(Sub->Fps()), SnapshotSeconds);
	}
}

void UMovieSceneKamiTwinSection::Begin(TSharedRef<FSharedPlaybackState> SharedPlaybackState, const UE::MovieScene::FEvaluationHookParams& Params) const
{
	Seek(SharedPlaybackState, Params, false);
}

void UMovieSceneKamiTwinSection::Update(TSharedRef<FSharedPlaybackState> SharedPlaybackState, const UE::MovieScene::FEvaluationHookParams& Params) const
{
	Seek(SharedPlaybackState, Params, false);
}

void UMovieSceneKamiTwinSection::End(TSharedRef<FSharedPlaybackState> SharedPlaybackState, const UE::MovieScene::FEvaluationHookParams& Params) const
{
	Seek(SharedPlaybackState, Params, true);
}

bool UMovieSceneKamiTwinTrack::SupportsType(TSubclassOf<UMovieSceneSection> SectionClass) const
{
	return SectionClass == UMovieSceneKamiTwinSection::StaticClass();
}

void UMovieSceneKamiTwinTrack::AddSection(UMovieSceneSection& Section)
{
	Sections.Add(&Section);
}

UMovieSceneSection* UMovieSceneKamiTwinTrack::CreateNewSection()
{
	return NewObject<UMovieSceneKamiTwinSection>(this, NAME_None, RF_Transactional);
}

#if WITH_EDITORONLY_DATA
FText UMovieSceneKamiTwinTrack::GetDisplayName() const
{
	return LOCTEXT("KamiTwinTrack", "Kami Twin");
}
#endif

#undef LOCTEXT_NAMESPACE
