// Copyright (c) 2026 jesus luque.
#include "KamiTwinTrackEditor.h"
#include "ISequencer.h"
#include "ISequencerSection.h"
#include "KamiTwinActor.h"
#include "MovieScene.h"
#include "MovieSceneKamiTwin.h"
#include "MovieSceneSequence.h"
#include "ScopedTransaction.h"
#include "Framework/MultiBox/MultiBoxBuilder.h"

#define LOCTEXT_NAMESPACE "KamiTwinTrackEditor"

TSharedRef<ISequencerTrackEditor> FKamiTwinTrackEditor::Create(TSharedRef<ISequencer> InSequencer)
{
	return MakeShared<FKamiTwinTrackEditor>(InSequencer);
}

FText FKamiTwinTrackEditor::GetDisplayName() const
{
	return LOCTEXT("Name", "Kami Twin");
}

bool FKamiTwinTrackEditor::SupportsType(TSubclassOf<UMovieSceneTrack> Type) const
{
	return Type == UMovieSceneKamiTwinTrack::StaticClass();
}

TSharedRef<ISequencerSection> FKamiTwinTrackEditor::MakeSectionInterface(UMovieSceneSection& SectionObject, UMovieSceneTrack& Track, FGuid ObjectBinding)
{
	return MakeShared<FSequencerSection>(SectionObject);
}

void FKamiTwinTrackEditor::BuildObjectBindingTrackMenu(FMenuBuilder& MenuBuilder, const TArray<FGuid>& ObjectBindings, const UClass* ObjectClass)
{
	if (!ObjectClass || !ObjectClass->IsChildOf(AKamiTwinActor::StaticClass())) return;
	MenuBuilder.AddMenuEntry(LOCTEXT("Add", "Kami Twin"),
		LOCTEXT("AddTip", "The twin's time follows the sequence, and a channel for each of its controls keys it."),
		FSlateIcon(), FUIAction(FExecuteAction::CreateSP(this, &FKamiTwinTrackEditor::AddTracks, ObjectBindings)));
}

void FKamiTwinTrackEditor::BuildTrackContextMenu(FMenuBuilder& MenuBuilder, UMovieSceneTrack* Track)
{
	if (!Cast<UMovieSceneKamiTwinTrack>(Track)) return;
	MenuBuilder.AddMenuEntry(LOCTEXT("Refresh", "Kami: add the twin's new controls"),
		LOCTEXT("RefreshTip", "A channel for each control the twin has now and the section has not."),
		FSlateIcon(), FUIAction(FExecuteAction::CreateSP(this, &FKamiTwinTrackEditor::RefreshControls, Track)));
}

namespace
{
	AKamiTwinActor* TwinOf(ISequencer& Sequencer, const FGuid& Binding)
	{
		for (TWeakObjectPtr<> Weak : Sequencer.FindObjectsInCurrentSequence(Binding))
			if (AKamiTwinActor* Twin = Cast<AKamiTwinActor>(Weak.Get())) return Twin;
		return nullptr;
	}
}

void FKamiTwinTrackEditor::AddTracks(TArray<FGuid> ObjectBindings)
{
	UMovieScene* Scene = GetFocusedMovieScene();
	TSharedPtr<ISequencer> Sequencer = GetSequencer();
	if (!Scene || !Sequencer || Scene->IsReadOnly()) return;
	const FScopedTransaction Transaction(LOCTEXT("AddTransaction", "Add Kami Twin track"));
	Scene->Modify();
	for (const FGuid& Binding : ObjectBindings)
	{
		if (Scene->FindTrack<UMovieSceneKamiTwinTrack>(Binding)) continue;
		UMovieSceneKamiTwinTrack* Track = Scene->AddTrack<UMovieSceneKamiTwinTrack>(Binding);
		if (!Track) continue;
		UMovieSceneKamiTwinSection* Section = Cast<UMovieSceneKamiTwinSection>(Track->CreateNewSection());
		Section->SetRange(Scene->GetPlaybackRange());
		if (AKamiTwinActor* Twin = TwinOf(*Sequencer, Binding)) Section->SetupControls(Twin);
		Track->AddSection(*Section);
	}
	Sequencer->NotifyMovieSceneDataChanged(EMovieSceneDataChangeType::MovieSceneStructureItemAdded);
}

void FKamiTwinTrackEditor::RefreshControls(UMovieSceneTrack* Track)
{
	TSharedPtr<ISequencer> Sequencer = GetSequencer();
	UMovieScene* Scene = GetFocusedMovieScene();
	FGuid Binding;
	if (!Sequencer || !Scene || !Scene->FindTrackBinding(*Track, Binding)) return;
	AKamiTwinActor* Twin = TwinOf(*Sequencer, Binding);
	if (!Twin) return;
	const FScopedTransaction Transaction(LOCTEXT("RefreshTransaction", "Kami Twin controls"));
	for (UMovieSceneSection* S : Track->GetAllSections())
		if (UMovieSceneKamiTwinSection* K = Cast<UMovieSceneKamiTwinSection>(S)) K->SetupControls(Twin);
	Sequencer->NotifyMovieSceneDataChanged(EMovieSceneDataChangeType::MovieSceneStructureItemsChanged);
}

#undef LOCTEXT_NAMESPACE
