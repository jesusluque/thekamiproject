// Copyright (c) 2026 jesus luque.
#pragma once

#include "CoreMinimal.h"
#include "MovieSceneTrack.h"
#include "Sections/MovieSceneHookSection.h"
#include "Channels/MovieSceneFloatChannel.h"
#include "Channels/MovieSceneBoolChannel.h"
#include "MovieSceneKamiTwin.generated.h"

class AKamiTwinActor;

/**
 * The "Kami Twin" track's section: the twin's time is the sequence's (from the section's start, x TimeScale, +
 * TimeOffset), and each of its controls a channel of keys, applied in time order over the simulation. The world at a
 * time is always the same (kami_twin.mjs sequence: from t = 0 with these keys, snapshots to scrub back), so a Movie
 * Render Queue render is frame by frame the same; while a sequence plays, it holds the clock (live mode waits).
 */
UCLASS(MinimalAPI, BlueprintType)
class UMovieSceneKamiTwinSection : public UMovieSceneHookSection
{
	GENERATED_BODY()
public:
	UMovieSceneKamiTwinSection(const FObjectInitializer& Init);

	/** Twin seconds at the section's start. */
	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "Kami")
	float TimeOffset = 0.f;
	/** Twin seconds per sequence second. */
	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "Kami", meta = (ClampMin = "0"))
	float TimeScale = 1.f;
	/** Seconds between the snapshots that make scrubbing back fast. */
	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "Kami", meta = (ClampMin = "0.1"))
	float SnapshotSeconds = 2.f;

	/** The controls with float keys (sliders, rotaries), by id, and their channels (same order). */
	UPROPERTY(VisibleAnywhere, BlueprintReadOnly, Category = "Kami")
	TArray<FName> FloatControls;
	UPROPERTY()
	TArray<FMovieSceneFloatChannel> FloatChannels;
	/** The controls with on/off keys (toggles, buttons), by id, and their channels. */
	UPROPERTY(VisibleAnywhere, BlueprintReadOnly, Category = "Kami")
	TArray<FName> BoolControls;
	UPROPERTY()
	TArray<FMovieSceneBoolChannel> BoolChannels;

	/** A channel for each control of the twin (list_controls), at its default value; the keys of the ones already
	 *  there are kept. False if the twin is not open. */
	UFUNCTION(BlueprintCallable, Category = "Kami")
	KAMITWIN_API bool SetupControls(AKamiTwinActor* Twin);

	/** The keys as kami_twin.mjs's sequence takes them, {control: [[t, v], ...]} in twin seconds: sampled at the
	 *  twin's rate between keys (the curves' shape) and at each key. */
	FString KeysJson(double Fps) const;
	/** Twin seconds at a sequence time (in the movie scene's tick resolution). */
	double TwinSeconds(FFrameTime Time, FFrameRate Resolution) const;

protected:
	virtual void Begin(TSharedRef<FSharedPlaybackState> SharedPlaybackState, const UE::MovieScene::FEvaluationHookParams& Params) const override;
	virtual void Update(TSharedRef<FSharedPlaybackState> SharedPlaybackState, const UE::MovieScene::FEvaluationHookParams& Params) const override;
	virtual void End(TSharedRef<FSharedPlaybackState> SharedPlaybackState, const UE::MovieScene::FEvaluationHookParams& Params) const override;
	virtual void PostEditImport() override;
	virtual void PostLoad() override;
#if WITH_EDITOR
	virtual void PostEditChangeProperty(FPropertyChangedEvent& Event) override;
#endif

private:
	virtual EMovieSceneChannelProxyType CacheChannelProxy() override;
	void Seek(TSharedRef<FSharedPlaybackState> SharedPlaybackState, const UE::MovieScene::FEvaluationHookParams& Params, bool bEnd) const;
	mutable FGuid KeysFor;
	mutable FString KeysCache;
};

/** "Kami Twin": on a KamiTwinActor's binding, the twin's time and controls follow the sequence. */
UCLASS(MinimalAPI, BlueprintType)
class UMovieSceneKamiTwinTrack : public UMovieSceneTrack
{
	GENERATED_BODY()
public:
	virtual const TArray<UMovieSceneSection*>& GetAllSections() const override { return Sections; }
	virtual bool IsEmpty() const override { return Sections.Num() == 0; }
	virtual bool SupportsType(TSubclassOf<UMovieSceneSection> SectionClass) const override;
	virtual void AddSection(UMovieSceneSection& Section) override;
	virtual UMovieSceneSection* CreateNewSection() override;
	virtual bool HasSection(const UMovieSceneSection& Section) const override { return Sections.Contains(&Section); }
	virtual void RemoveSection(UMovieSceneSection& Section) override { Sections.Remove(&Section); }
	virtual void RemoveSectionAt(int32 Index) override { Sections.RemoveAt(Index); }
	virtual void RemoveAllAnimationData() override { Sections.Empty(); }
#if WITH_EDITORONLY_DATA
	virtual FText GetDisplayName() const override;
#endif

	UPROPERTY()
	TArray<TObjectPtr<UMovieSceneSection>> Sections;
};
