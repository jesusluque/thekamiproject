// Copyright (c) 2026 jesus luque.
#pragma once

#include "CoreMinimal.h"
#include "MovieSceneTrackEditor.h"

/** Sequencer's "Kami Twin" track: on a KamiTwinActor's binding, a section with a channel per control of the twin. */
class FKamiTwinTrackEditor : public FMovieSceneTrackEditor
{
public:
	explicit FKamiTwinTrackEditor(TSharedRef<ISequencer> InSequencer) : FMovieSceneTrackEditor(InSequencer) {}
	static TSharedRef<ISequencerTrackEditor> Create(TSharedRef<ISequencer> InSequencer);

	virtual FText GetDisplayName() const override;
	virtual bool SupportsType(TSubclassOf<UMovieSceneTrack> Type) const override;
	virtual TSharedRef<ISequencerSection> MakeSectionInterface(UMovieSceneSection& SectionObject, UMovieSceneTrack& Track, FGuid ObjectBinding) override;
	virtual void BuildObjectBindingTrackMenu(FMenuBuilder& MenuBuilder, const TArray<FGuid>& ObjectBindings, const UClass* ObjectClass) override;
	virtual void BuildTrackContextMenu(FMenuBuilder& MenuBuilder, UMovieSceneTrack* Track) override;

private:
	void AddTracks(TArray<FGuid> ObjectBindings);
	void RefreshControls(UMovieSceneTrack* Track);
};
