// Copyright (c) 2026 jesus luque.
// The editor's way in: the Kami button of the toolbar and Tools > Kami > "Kami panel" (KamiPanel.cpp), "Add kami
// twin..." (a package's <id>.usda, placed in front of the camera) and "Kami console", a tab that runs kami scene lines on the twins of the editor (or PIE) world:
//   ph5: switch on, +2 wait          (kami's script, run_script)
//   ph5.get_state {}                 (one of the twin's MCP tools, JSON arguments)
//   wait 3                           (advance the clock)
// And MCP tools on the plugin's server, to show the editor at work without a screen (-RenderOffscreen):
//   editor_setup    the Kami console beside the viewport, a twin selected (its Details) and framed
//   editor_panel    the Kami panel: its page, an object added or chosen, a flow played
//   editor_console  a line typed into the Kami console and run there
//   editor_capture  the editor's main window as it is drawn (Slate), with the Kami console over it, as a PNG
#include "AssetCompilingManager.h"
#include "DesktopPlatformModule.h"
#include "ShaderCompiler.h"
#include "Components/PrimitiveComponent.h"
#include "Engine/DirectionalLight.h"
#include "Engine/Texture2D.h"
#include "GameFramework/PlayerStart.h"
#include "Materials/MaterialInstanceDynamic.h"
#include "Materials/MaterialInterface.h"
#include "Materials/Material.h"
#include "Dom/JsonObject.h"
#include "Engine/TextureRenderTarget2D.h"
#include "EngineUtils.h"
#include "IImageWrapper.h"
#include "IImageWrapperModule.h"
#include "KamiMcpTools.h"
#include "KamiPanel.h"
#include "Misc/Base64.h"
#include "RenderingThread.h"
#include "Serialization/JsonReader.h"
#include "Serialization/JsonSerializer.h"
#include "Serialization/JsonWriter.h"
#include "Slate/WidgetRenderer.h"
#include "TextureResource.h"
#include "Widgets/SWindow.h"
#include "Editor.h"
#include "Framework/Application/SlateApplication.h"
#include "Framework/Docking/TabManager.h"
#include "IDesktopPlatform.h"
#include "KamiTwinActor.h"
#include "KamiTwinTrackEditor.h"
#include "MovieSceneKamiTwin.h"
#include "LevelSequence.h"
#include "MovieScene.h"
#include "LevelSequenceEditorBlueprintLibrary.h"
#include "AssetRegistry/AssetRegistryModule.h"
#include "FileHelpers.h"
#include "Misc/PackageName.h"
#include "ISequencerModule.h"
#include "KamiTwinSubsystem.h"
#include "LevelEditorViewport.h"
#include "Modules/ModuleManager.h"
#include "ToolMenus.h"
#include "Widgets/Docking/SDockTab.h"
#include "Widgets/Input/SButton.h"
#include "Widgets/Input/SCheckBox.h"
#include "Widgets/Input/SEditableTextBox.h"
#include "Widgets/Input/SMultiLineEditableTextBox.h"
#include "Widgets/Layout/SBox.h"
#include "Widgets/SBoxPanel.h"
#include "Widgets/Text/STextBlock.h"

#define LOCTEXT_NAMESPACE "KamiTwinEditor"

namespace
{
const FName ConsoleTab(TEXT("KamiConsole"));

using KamiPanel::Twins;

void AddTwin()
{
	IDesktopPlatform* Desktop = FDesktopPlatformModule::Get();
	UKamiTwinSubsystem* S = Twins();
	if (!Desktop || !S) return;
	TArray<FString> Files;
	const void* Parent = FSlateApplication::Get().FindBestParentWindowHandleForDialogs(nullptr);
	if (!Desktop->OpenFileDialog(Parent, TEXT("A kami twin (package/<id>/<id>.usda)"), FString(), FString(),
			TEXT("USD twin (*.usda)|*.usda"), EFileDialogFlags::None, Files) || Files.Num() == 0)
	{
		return;
	}
	KamiPanel::Add(Files[0]);
}

class SKamiConsole : public SCompoundWidget
{
public:
	SLATE_BEGIN_ARGS(SKamiConsole) {}
	SLATE_END_ARGS()

	void Construct(const FArguments&)
	{
		GConsole = SharedThis(this);
		ChildSlot
		[
			SNew(SVerticalBox)
			+ SVerticalBox::Slot().AutoHeight().Padding(4)
			[
				SNew(SHorizontalBox)
				+ SHorizontalBox::Slot().FillWidth(1.f).VAlign(VAlign_Center)
				[
					SNew(STextBlock).Text_Lambda([] {
						UKamiTwinSubsystem* S = Twins();
						if (!S) return LOCTEXT("NoWorld", "no world");
						const TArray<FString> Ids = S->TwinIds();
						return Ids.Num() ? FText::FromString(TEXT("twins: ") + FString::Join(Ids, TEXT(", ")))
										 : LOCTEXT("NoTwins", "no twins: Tools > Kami > Add kami twin...");
					})
				]
				+ SHorizontalBox::Slot().AutoWidth().Padding(8, 0)
				[
					SNew(SCheckBox)
					.IsChecked_Lambda([] { UKamiTwinSubsystem* S = Twins(); return S && S->bLive ? ECheckBoxState::Checked : ECheckBoxState::Unchecked; })
					.OnCheckStateChanged_Lambda([](ECheckBoxState State) { if (UKamiTwinSubsystem* S = Twins()) S->bLive = State == ECheckBoxState::Checked; })
					[SNew(STextBlock).Text(LOCTEXT("Live", "live clock"))]
				]
			]
			+ SVerticalBox::Slot().AutoHeight().Padding(4)
			[
				SNew(SHorizontalBox)
				+ SHorizontalBox::Slot().FillWidth(1.f)
				[
					SAssignNew(Line, SEditableTextBox)
					.HintText(LOCTEXT("Hint", "ph5: switch on, +2 wait   |   ph5.get_state {}   |   wait 3"))
					.OnTextCommitted_Lambda([this](const FText&, ETextCommit::Type How) { if (How == ETextCommit::OnEnter) Run(); })
				]
				+ SHorizontalBox::Slot().AutoWidth().Padding(4, 0)
				[
					SNew(SButton).Text(LOCTEXT("Run", "Run")).OnClicked_Lambda([this] { Run(); return FReply::Handled(); })
				]
			]
			+ SVerticalBox::Slot().FillHeight(1.f).Padding(4)
			[
				SAssignNew(Output, SMultiLineEditableTextBox).IsReadOnly(true).AutoWrapText(true)
			]
		];
	}

	/** Types a line into the box and runs it, as a person would; returns what the console printed. */
	FString RunLine(const FString& Text)
	{
		Line->SetText(FText::FromString(Text));
		Run();
		return Last;
	}

	static TWeakPtr<SKamiConsole> GConsole;

private:
	void Run()
	{
		UKamiTwinSubsystem* S = Twins();
		const FString Text = Line->GetText().ToString().TrimStartAndEnd();
		if (!S || Text.IsEmpty()) return;
		const TArray<FString> Ids = S->TwinIds();
		FString Result;
		const bool bOk = S->SceneLine(Ids.Num() ? Ids[0] : FString(), Text, 0.0, Result);
		Last = FString::Printf(TEXT("%s%s"), bOk ? TEXT("") : TEXT("error: "), *Result);
		Log = FString::Printf(TEXT("> %s\n%s\n\n"), *Text, *Last) + Log;
		Output->SetText(FText::FromString(Log.Left(64 * 1024)));
	}

	TSharedPtr<SEditableTextBox> Line;
	TSharedPtr<SMultiLineEditableTextBox> Output;
	FString Log, Last;
};

TWeakPtr<SKamiConsole> SKamiConsole::GConsole;

// ---- MCP tools for the editor -------------------------------------------------------------------------------------

TSharedPtr<FJsonObject> ParseArgs(const FString& Text)
{
	TSharedPtr<FJsonObject> O;
	const TSharedRef<TJsonReader<>> R = TJsonReaderFactory<>::Create(Text);
	if (!FJsonSerializer::Deserialize(R, O) || !O.IsValid()) O = MakeShared<FJsonObject>();
	return O;
}

FString Answer(const TArray<TSharedPtr<FJsonValue>>& Content)
{
	TSharedRef<FJsonObject> O = MakeShared<FJsonObject>();
	O->SetArrayField(TEXT("content"), Content);
	FString Out;
	const TSharedRef<TJsonWriter<>> W = TJsonWriterFactory<>::Create(&Out);
	FJsonSerializer::Serialize(O, W);
	return Out;
}

TSharedPtr<FJsonValue> TextItem(const FString& Text)
{
	TSharedRef<FJsonObject> I = MakeShared<FJsonObject>();
	I->SetStringField(TEXT("type"), TEXT("text"));
	I->SetStringField(TEXT("text"), Text);
	return MakeShared<FJsonValueObject>(I);
}

FString Shown(const TSharedPtr<FJsonValue>& V)
{
	if (!V.IsValid()) return FString();
	if (V->Type == EJson::Number) return FString::SanitizeFloat(V->AsNumber());
	if (V->Type == EJson::Boolean) return V->AsBool() ? TEXT("on") : TEXT("off");
	if (V->Type == EJson::String) return V->AsString();
	if (V->Type == EJson::Object)
	{
		const TSharedPtr<FJsonObject> O = V->AsObject();
		if (O->HasField(TEXT("value")))
		{
			FString Unit;
			O->TryGetStringField(TEXT("unit"), Unit);
			return (Shown(O->TryGetField(TEXT("value"))) + TEXT(" ") + Unit).TrimEnd();
		}
	}
	FString Out;
	const TSharedRef<TJsonWriter<TCHAR, TCondensedJsonPrintPolicy<TCHAR>>> W = TJsonWriterFactory<TCHAR, TCondensedJsonPrintPolicy<TCHAR>>::Create(&Out);
	FJsonSerializer::Serialize(V, FString(), W);
	return Out;
}

/** Each twin's Details "Kami|Now" fields from its get_state. */
void RefreshDetails()
{
	UKamiTwinSubsystem* S = Twins();
	if (!S) return;
	for (const FString& Id : S->TwinIds())
	{
		AKamiTwinActor* A = S->ActorOf(Id);
		FString Out;
		if (!A || !S->Call(TEXT("tool"), FString::Printf(TEXT("{\"object\":\"%s\",\"name\":\"get_state\",\"arguments\":{}}"), *Id), Out)) continue;
		const TSharedPtr<FJsonObject> G = ParseArgs(Out);
		double T = 0.0;
		if (G->TryGetNumberField(TEXT("t"), T)) A->Time = FString::Printf(TEXT("t = %.2f s"), T);
		const TSharedPtr<FJsonValue> R = G->TryGetField(TEXT("readout"));
		if (R.IsValid() && R->Type == EJson::Array)
		{
			TArray<FString> Lines;
			for (const TSharedPtr<FJsonValue>& L : R->AsArray()) Lines.Add(Shown(L));
			A->Readout = FString::Join(Lines, TEXT("\n"));
		}
		else if (R.IsValid() && R->Type == EJson::Object)
		{
			// {"en": [...], "es": [...]}: the English sentences.
			const TArray<TSharedPtr<FJsonValue>>* En = nullptr;
			TArray<FString> Lines;
			if (R->AsObject()->TryGetArrayField(TEXT("en"), En) && En)
				for (const TSharedPtr<FJsonValue>& L : *En) Lines.Add(Shown(L));
			A->Readout = FString::Join(Lines, TEXT("\n"));
		}
		else if (R.IsValid()) A->Readout = Shown(R);
		const auto Fill = [&G](const TCHAR* Field, FString& To) {
			const TSharedPtr<FJsonObject>* O = nullptr;
			if (!G->TryGetObjectField(Field, O) || !O) return;
			TArray<FString> Lines;
			for (const TPair<FString, TSharedPtr<FJsonValue>>& P : (*O)->Values) Lines.Add(P.Key + TEXT(": ") + Shown(P.Value));
			To = FString::Join(Lines, TEXT("\n"));
		};
		Fill(TEXT("controls"), A->Controls);
		Fill(TEXT("states"), A->States);
	}
}

void RedrawViewports()
{
	if (!GEditor) return;
	// Materials and meshes finished first (a translucent glass still compiling is drawn as a grey disc).
	FAssetCompilingManager::Get().FinishAllCompilation();
	if (GShaderCompilingManager) GShaderCompilingManager->FinishAllCompilation();
	for (FLevelEditorViewportClient* C : GEditor->GetLevelViewportClients())
	{
		if (!C) continue;
		C->SetRealtime(true);
		C->Invalidate();
		if (C->Viewport) C->Viewport->Draw();
	}
	FlushRenderingCommands();
}

TSharedPtr<SWindow> ConsoleWindow()
{
	const TSharedPtr<SKamiConsole> C = SKamiConsole::GConsole.Pin();
	return C.IsValid() ? FSlateApplication::Get().FindWidgetWindow(C.ToSharedRef()) : nullptr;
}

FString EditorSetup(const FString& ArgsJson, FString& Error)
{
	const TSharedPtr<FJsonObject> A = ParseArgs(ArgsJson);
	UKamiTwinSubsystem* S = Twins();
	if (!S || !GEditor) { Error = TEXT("no editor world"); return FString(); }
	FString Id;
	if (!A->TryGetStringField(TEXT("object"), Id) && S->TwinIds().Num()) Id = S->TwinIds()[0];
	AKamiTwinActor* Actor = S->ActorOf(Id);
	if (!Actor) { Error = TEXT("no twin '") + Id + TEXT("' in the editor world (select_object first)"); return FString(); }
	const int32 W = A->HasField(TEXT("width")) ? int32(A->GetNumberField(TEXT("width"))) : 1920;
	const int32 H = A->HasField(TEXT("height")) ? int32(A->GetNumberField(TEXT("height"))) : 1080;

	const TSharedPtr<SWindow> Root = FGlobalTabmanager::Get()->GetRootWindow();
	if (Root.IsValid())
	{
		Root->MoveWindowTo(FVector2D(0, 0));
		Root->Resize(FVector2D(W, H));
	}
	bool bConsole = true;
	A->TryGetBoolField(TEXT("console"), bConsole);
	if (bConsole) FGlobalTabmanager::Get()->TryInvokeTab(ConsoleTab);
	if (const TSharedPtr<SWindow> Win = ConsoleWindow(); Win.IsValid() && Win != Root)
	{
		Win->Resize(FVector2D(W * 0.32, H * 0.36));
		Win->MoveWindowTo(FVector2D(W * 0.015, H * 0.6));
	}

	GEditor->SelectNone(false, true);
	GEditor->SelectActor(Actor, true, true, true);
	GEditor->NoteSelectionChange();

	// The twin's front (+y in Unreal) towards the camera, a little from the left and above.
	FVector Origin, Extent;
	Actor->GetActorBounds(false, Origin, Extent, true);
	const double Radius = FMath::Max(Extent.Size(), 5.0);
	double Distance = 2.4;
	A->TryGetNumberField(TEXT("distance"), Distance);
	// azimuth turns the camera about the vertical (degrees, 0 = in front: +y in Unreal), elevation raises it.
	double Azimuth = 0.0, Elevation = 9.0;
	A->TryGetNumberField(TEXT("azimuth"), Azimuth);
	A->TryGetNumberField(TEXT("elevation"), Elevation);
	const FVector Dir = FRotator(float(Elevation), float(90.0 + 14.0 + Azimuth), 0.f).Vector();
	FString Where;
	for (FLevelEditorViewportClient* C : GEditor->GetLevelViewportClients())
	{
		if (!C || !C->IsPerspective()) continue;
		C->SetViewLocation(Origin + Dir * Radius * Distance);
		C->SetViewRotation((-Dir).Rotation());
		C->EngineShowFlags.SetOnScreenDebug(false);
		// No transform gizmo on the selected twin (offscreen it is drawn as a white shape under the object).
		C->ShowWidget(false);
		C->EngineShowFlags.SetModeWidgets(false);
		// No editor sprites (PlayerStart, lights), volumes or brushes over the scene.
		C->EngineShowFlags.SetBillboardSprites(false);
		C->EngineShowFlags.SetVolumes(false);
		C->EngineShowFlags.SetBSP(false);
		// Exposure from the world (the plugin's manual post-process volume), not the viewport's own.
		C->ExposureSettings.bFixed = false;
		Where = FString::Printf(TEXT("camera at %s looking %s, object at %s"), *C->GetViewLocation().ToString(), *C->GetViewRotation().ToString(), *Origin.ToString());
	}
	// Nothing but the twins and the studio drawn: the level's PlayerStart (its capsule, arrow and sprite) hidden.
	for (TActorIterator<APlayerStart> It(Actor->GetWorld()); It; ++It) It->SetIsTemporarilyHiddenInEditor(true);
	// The studio lights as the game's captures set them: the key over the camera's left shoulder, the fill from its right.
	{
		const FVector Eye = Origin + Dir * Radius * Distance;
		const FVector Right = FRotationMatrix((-Dir).Rotation()).GetUnitAxis(EAxis::Y);
		const double D = Radius * Distance;   // as KamiView::AimStudio (the runtime module's, private) does it
		for (TActorIterator<ADirectionalLight> It(Actor->GetWorld()); It; ++It)
		{
			if (It->Tags.Contains(TEXT("KamiStudioKey"))) It->SetActorRotation((Origin - (Eye + FVector(0, 0, D * 0.6) - Right * D * 0.5)).Rotation());
			else if (It->Tags.Contains(TEXT("KamiStudioFill"))) It->SetActorRotation((Origin - (Eye + Right * D)).Rotation());
		}
	}
	// hide: parts not drawn in the editor, by name (comma list, e.g. "recessed_cover_glass").
	FString HideList, Hidden;
	if (A->TryGetStringField(TEXT("hide"), HideList))
	{
		TArray<FString> Names;
		HideList.ParseIntoArray(Names, TEXT(","));
		TArray<UPrimitiveComponent*> Parts;
		Actor->GetComponents<UPrimitiveComponent>(Parts);
		for (UPrimitiveComponent* P : Parts)
			for (const FString& N : Names)
				if (!N.TrimStartAndEnd().IsEmpty() && P->GetName().Contains(N.TrimStartAndEnd())) { P->SetVisibility(false); Hidden += TEXT(" ") + P->GetName(); }
	}
	S->bLive = false;
	// No engine on-screen messages over the viewport (e.g. the directional light notice).
	GAreScreenMessagesEnabled = false;
	RefreshDetails();
	RedrawViewports();
	return Answer({TextItem(FString::Printf(TEXT("editor %dx%d, %s selected, Kami console %s; %s; hidden:%s"), W, H, *Id,
		ConsoleWindow().IsValid() ? TEXT("open") : TEXT("not found"), *Where, Hidden.IsEmpty() ? TEXT(" none") : *Hidden))});
}

FString EditorConsole(const FString& ArgsJson, FString& Error)
{
	const TSharedPtr<FJsonObject> A = ParseArgs(ArgsJson);
	FString Text;
	if (!A->TryGetStringField(TEXT("line"), Text) || Text.IsEmpty()) { Error = TEXT("line is required"); return FString(); }
	TSharedPtr<SKamiConsole> C = SKamiConsole::GConsole.Pin();
	if (!C.IsValid())
	{
		FGlobalTabmanager::Get()->TryInvokeTab(ConsoleTab);
		C = SKamiConsole::GConsole.Pin();
	}
	if (!C.IsValid()) { Error = TEXT("the Kami console could not be opened"); return FString(); }
	const FString Out = C->RunLine(Text);
	RefreshDetails();
	return Answer({TextItem(Out)});
}

/** A LevelSequence for a twin with a "Kami Twin" track: its controls keyed as given, opened in Sequencer, at a frame. */
FString EditorSequence(const FString& ArgsJson, FString& Error)
{
	const TSharedPtr<FJsonObject> A = ParseArgs(ArgsJson);
	FString Path = TEXT("/Game/Kami/KamiSequence");
	A->TryGetStringField(TEXT("path"), Path);
	ULevelSequence* Seq = LoadObject<ULevelSequence>(nullptr, *(Path + TEXT(".") + FPackageName::GetShortName(Path)));
	FString Out;
	const TSharedPtr<FJsonObject>* Keys = nullptr;
	if (A->TryGetObjectField(TEXT("keys"), Keys))
	{
		UKamiTwinSubsystem* S = Twins();
		FString Id;
		if (S && !A->TryGetStringField(TEXT("object"), Id) && S->TwinIds().Num()) Id = S->TwinIds()[0];
		AKamiTwinActor* Actor = S ? S->ActorOf(Id) : nullptr;
		if (!Actor) { Error = TEXT("no twin '") + Id + TEXT("'"); return FString(); }
		double Seconds = 24.0, Fps = 30.0;
		A->TryGetNumberField(TEXT("seconds"), Seconds);
		A->TryGetNumberField(TEXT("fps"), Fps);
		UPackage* Package = Seq ? Seq->GetPackage() : CreatePackage(*Path);
		if (!Seq)
		{
			Seq = NewObject<ULevelSequence>(Package, FName(*FPackageName::GetShortName(Path)), RF_Public | RF_Standalone | RF_Transactional);
			Seq->Initialize();
			FAssetRegistryModule::AssetCreated(Seq);
		}
		UMovieScene* Scene = Seq->GetMovieScene();
		Scene->Modify();
		while (Scene->GetPossessableCount() > 0)
		{
			const FGuid G = Scene->GetPossessable(0).GetGuid();
			Seq->UnbindPossessableObjects(G);
			Scene->RemovePossessable(G);
		}
		Scene->SetDisplayRate(FFrameRate(FMath::RoundToInt(Fps), 1));
		const FFrameRate Tick = Scene->GetTickResolution();
		const FFrameNumber End = Tick.AsFrameNumber(Seconds);
		Scene->SetPlaybackRange(TRange<FFrameNumber>(FFrameNumber(0), End));
		Scene->SetViewRange(-0.5, Seconds + 0.5);
		Scene->SetWorkingRange(-0.5, Seconds + 0.5);
		const FGuid Binding = Scene->AddPossessable(Actor->GetActorLabel(), Actor->GetClass());
		Seq->BindPossessableObject(Binding, *Actor, Actor->GetWorld());
		UMovieSceneKamiTwinTrack* Track = Scene->AddTrack<UMovieSceneKamiTwinTrack>(Binding);
		UMovieSceneKamiTwinSection* Section = Cast<UMovieSceneKamiTwinSection>(Track->CreateNewSection());
		Section->SetRange(TRange<FFrameNumber>(FFrameNumber(0), End));
		if (!Section->SetupControls(Actor)) { Error = TEXT("the twin's controls could not be listed"); return FString(); }
		Track->AddSection(*Section);
		int32 Count = 0;
		for (const TPair<FString, TSharedPtr<FJsonValue>>& K : (*Keys)->Values)
		{
			const FName Control(*K.Key);
			const int32 F = Section->FloatControls.IndexOfByKey(Control), B = Section->BoolControls.IndexOfByKey(Control);
			if (F == INDEX_NONE && B == INDEX_NONE) { Error = TEXT("no control '") + K.Key + TEXT("'"); return FString(); }
			for (const TSharedPtr<FJsonValue>& V : K.Value->AsArray())
			{
				const TArray<TSharedPtr<FJsonValue>>& Key = V->AsArray();
				if (Key.Num() < 2) continue;
				const FFrameNumber At = Tick.AsFrameNumber(Key[0]->AsNumber());
				const double Value = Key[1]->Type == EJson::Boolean ? (Key[1]->AsBool() ? 1.0 : 0.0) : Key[1]->AsNumber();
				const FString Interp = Key.Num() > 2 ? Key[2]->AsString() : TEXT("linear");
				if (B != INDEX_NONE) Section->BoolChannels[B].GetData().UpdateOrAddKey(At, Value != 0.0);
				else if (Interp == TEXT("constant")) Section->FloatChannels[F].AddConstantKey(At, float(Value));
				else if (Interp == TEXT("auto")) Section->FloatChannels[F].AddCubicKey(At, float(Value));
				else Section->FloatChannels[F].AddLinearKey(At, float(Value));
				++Count;
			}
		}
		Section->MarkAsChanged();
		UEditorLoadingAndSavingUtils::SavePackages({Package}, false);
		Out += FString::Printf(TEXT("%s: %s bound, %.1f s at %.0f fps, %d keys on %d float and %d bool channels (%s; %s). "), *Path, *Id, Seconds, Fps, Count,
			Section->FloatControls.Num(), Section->BoolControls.Num(),
			*FString::JoinBy(Section->FloatControls, TEXT(","), [](FName N) { return N.ToString(); }),
			*FString::JoinBy(Section->BoolControls, TEXT(","), [](FName N) { return N.ToString(); }));
	}
	if (!Seq) { Error = TEXT("no sequence at ") + Path + TEXT(" (give keys to make it)"); return FString(); }
	bool bOpen = true;
	A->TryGetBoolField(TEXT("open"), bOpen);
	if (bOpen && ULevelSequenceEditorBlueprintLibrary::GetCurrentLevelSequence() != Seq) ULevelSequenceEditorBlueprintLibrary::OpenLevelSequence(Seq);
	int32 Frame = 0;
	if (A->TryGetNumberField(TEXT("frame"), Frame))
	{
		ULevelSequenceEditorBlueprintLibrary::SetCurrentTime(Frame);
		ULevelSequenceEditorBlueprintLibrary::Pause();
		Out += FString::Printf(TEXT("at frame %d. "), Frame);
	}
	if (UKamiTwinSubsystem* S = Twins())
	{
		FString State;
		for (const FString& Id : S->TwinIds())
			if (S->Call(TEXT("frame"), TEXT("{\"object\":\"") + Id + TEXT("\"}"), State)) Out += Id + TEXT(": ") + State.Left(400) + TEXT(" ");
	}
	RefreshDetails();
	return Answer({TextItem(Out)});
}

FString EditorInspect(const FString& ArgsJson, FString& Error)
{
	const TSharedPtr<FJsonObject> A = ParseArgs(ArgsJson);
	UKamiTwinSubsystem* S = Twins();
	FString Id;
	if (S && !A->TryGetStringField(TEXT("object"), Id) && S->TwinIds().Num()) Id = S->TwinIds()[0];
	AKamiTwinActor* Actor = S ? S->ActorOf(Id) : nullptr;
	if (!Actor) { Error = TEXT("no twin '") + Id + TEXT("'"); return FString(); }
	TArray<UPrimitiveComponent*> Parts;
	Actor->GetComponents<UPrimitiveComponent>(Parts);
	FString Out = FString::Printf(TEXT("%s: %d parts\n"), *Id, Parts.Num());
	for (UPrimitiveComponent* P : Parts)
	{
		UMaterialInterface* M = P->GetNumMaterials() ? P->GetMaterial(0) : nullptr;
		const UMaterial* Base = M ? M->GetMaterial() : nullptr;
		const FBoxSphereBounds B = P->Bounds;
		Out += FString::Printf(TEXT("%s visible=%d hiddenInGame=%d material=%s base=%s blend=%d sort=%d center=%s extent=%s\n"),
			*P->GetName(), P->IsVisible() ? 1 : 0, P->bHiddenInGame ? 1 : 0, M ? *M->GetName() : TEXT("-"),
			Base ? *Base->GetName() : TEXT("-"), M ? int32(M->GetBlendMode()) : -1, P->TranslucencySortPriority,
			*B.Origin.ToCompactString(), *B.BoxExtent.ToCompactString());
		UTexture* Tex = nullptr;
		if (M && M->GetTextureParameterValue(FHashedMaterialParameterInfo(TEXT("BaseColorTex")), Tex) && Tex)
		{
			const UTexture2D* T2 = Cast<UTexture2D>(Tex);
			Out += FString::Printf(TEXT("    BaseColorTex=%s %dx%d mips=%d resident=%d neverStream=%d srgb=%d resource=%d\n"), *Tex->GetName(),
				T2 ? T2->GetSizeX() : 0, T2 ? T2->GetSizeY() : 0, T2 ? T2->GetNumMips() : 0, T2 ? T2->GetNumResidentMips() : 0,
				Tex->NeverStream ? 1 : 0, Tex->SRGB ? 1 : 0, Tex->GetResource() ? 1 : 0);
		}
		FLinearColor Tint;
		if (M && M->GetVectorParameterValue(FHashedMaterialParameterInfo(TEXT("BaseColor")), Tint) && P->GetName().Contains(TEXT("dial")))
			Out += FString::Printf(TEXT("    BaseColor=%s\n"), *Tint.ToString());
	}
	Out += TEXT("actors in the world:\n");
	for (TActorIterator<AActor> It(Actor->GetWorld()); It; ++It)
	{
		TArray<UPrimitiveComponent*> Prims;
		It->GetComponents<UPrimitiveComponent>(Prims);
		Out += FString::Printf(TEXT("  %s (%s) hidden=%d primitives=%d\n"), *It->GetActorNameOrLabel(), *It->GetClass()->GetName(), It->IsHidden() ? 1 : 0, Prims.Num());
	}
	return Answer({TextItem(Out)});
}

bool DrawWindow(const TSharedRef<SWindow>& Window, int32 W, int32 H, bool bGamma, TArray<FColor>& Pixels)
{
	UTextureRenderTarget2D* Target = NewObject<UTextureRenderTarget2D>();
	Target->ClearColor = FLinearColor::Black;
	Target->InitCustomFormat(W, H, PF_B8G8R8A8, !bGamma);
	Target->UpdateResourceImmediate(true);
	FWidgetRenderer Renderer(bGamma, true);
	Renderer.DrawWindow(Target, Window->GetHittestGrid(), Window, 1.f, FVector2D(W, H), 0.f);
	FlushRenderingCommands();
	FTextureRenderTargetResource* R = Target->GameThread_GetRenderTargetResource();
	const bool bOk = R && R->ReadPixels(Pixels) && Pixels.Num() == W * H;
	Target->MarkAsGarbage();
	return bOk;
}

FString EditorCapture(const FString& ArgsJson, FString& Error)
{
	const TSharedPtr<FJsonObject> A = ParseArgs(ArgsJson);
	const TSharedPtr<SWindow> Root = FGlobalTabmanager::Get()->GetRootWindow();
	if (!Root.IsValid()) { Error = TEXT("no editor window"); return FString(); }
	bool bGamma = true;
	A->TryGetBoolField(TEXT("gamma"), bGamma);
	// showflags: "Translucency=0,LensFlares=0,Bloom=1" (engine show flag names), kept by the viewports afterwards.
	FString Flags, FlagNote;
	if (A->TryGetStringField(TEXT("showflags"), Flags) && GEditor)
	{
		TArray<FString> Items;
		Flags.ParseIntoArray(Items, TEXT(","));
		for (const FString& Item : Items)
		{
			FString Name, Value;
			if (!Item.Split(TEXT("="), &Name, &Value)) { Name = Item; Value = TEXT("1"); }
			const int32 Index = FEngineShowFlags::FindIndexByName(*Name.TrimStartAndEnd());
			if (Index == INDEX_NONE) { FlagNote += TEXT(" unknown flag ") + Name; continue; }
			for (FLevelEditorViewportClient* C : GEditor->GetLevelViewportClients())
				if (C) C->EngineShowFlags.SetSingleFlag(uint32(Index), Value.TrimStartAndEnd() != TEXT("0"));
			FlagNote += TEXT(" ") + Name.TrimStartAndEnd() + TEXT("=") + Value.TrimStartAndEnd();
		}
	}
	RefreshDetails();
	RedrawViewports();
	const FVector2D Size = Root->GetSizeInScreen();
	const int32 W = FMath::Max(64, int32(Size.X)), H = FMath::Max(64, int32(Size.Y));
	TArray<FColor> Pixels;
	if (!DrawWindow(Root.ToSharedRef(), W, H, bGamma, Pixels)) { Error = TEXT("the editor window could not be drawn"); return FString(); }
	// The Kami console's own window, pasted where it stands over the main one.
	if (const TSharedPtr<SWindow> Win = ConsoleWindow(); Win.IsValid() && Win != Root)
	{
		const FVector2D CS = Win->GetSizeInScreen();
		const FVector2D At = Win->GetPositionInScreen() - Root->GetPositionInScreen();
		const int32 CW = FMath::Max(16, int32(CS.X)), CH = FMath::Max(16, int32(CS.Y));
		TArray<FColor> Sub;
		if (DrawWindow(Win.ToSharedRef(), CW, CH, bGamma, Sub))
		{
			for (int32 Y = 0; Y < CH; ++Y)
				for (int32 X = 0; X < CW; ++X)
				{
					const int32 TX = int32(At.X) + X, TY = int32(At.Y) + Y;
					if (TX >= 0 && TY >= 0 && TX < W && TY < H) Pixels[TY * W + TX] = Sub[Y * CW + X];
				}
		}
	}
	for (FColor& P : Pixels) P.A = 255;
	IImageWrapperModule& Images = FModuleManager::LoadModuleChecked<IImageWrapperModule>(TEXT("ImageWrapper"));
	TSharedPtr<IImageWrapper> Writer = Images.CreateImageWrapper(EImageFormat::PNG);
	Writer->SetRaw(Pixels.GetData(), Pixels.Num() * sizeof(FColor), W, H, ERGBFormat::BGRA, 8);
	const TArray64<uint8>& Encoded = Writer->GetCompressed();
	TSharedRef<FJsonObject> Img = MakeShared<FJsonObject>();
	Img->SetStringField(TEXT("type"), TEXT("image"));
	Img->SetStringField(TEXT("data"), FBase64::Encode(Encoded.GetData(), uint32(Encoded.Num())));
	Img->SetStringField(TEXT("mimeType"), TEXT("image/png"));
	return Answer({MakeShared<FJsonValueObject>(Img), TextItem(FString::Printf(TEXT("editor window %dx%d%s"), W, H, *FlagNote))});
}
}

FString KamiPanel::Sequence(const FString& ArgumentsJson, FString& Error) { return EditorSequence(ArgumentsJson, Error); }

class FKamiTwinEditorModule : public IModuleInterface
{
public:
	virtual void StartupModule() override
	{
		TrackEditor = FModuleManager::LoadModuleChecked<ISequencerModule>("Sequencer").RegisterTrackEditor(FOnCreateTrackEditor::CreateStatic(&FKamiTwinTrackEditor::Create));
		FGlobalTabmanager::Get()->RegisterNomadTabSpawner(ConsoleTab, FOnSpawnTab::CreateLambda([](const FSpawnTabArgs&) {
			return SNew(SDockTab).TabRole(ETabRole::NomadTab)[SNew(SKamiConsole)];
		}))
			.SetDisplayName(LOCTEXT("ConsoleTitle", "Kami console"))
			.SetMenuType(ETabSpawnerMenuType::Hidden);
		KamiPanel::Register(FSimpleDelegate::CreateLambda([] { FGlobalTabmanager::Get()->TryInvokeTab(ConsoleTab); }));
		UToolMenus::RegisterStartupCallback(FSimpleMulticastDelegate::FDelegate::CreateRaw(this, &FKamiTwinEditorModule::Menus));
		KamiMcpTools::Add(TEXT("editor_setup"), TEXT("The editor ready to be shown: its main window at width x height, the Kami console beside the viewport, a twin selected (Details: Kami|Now) and framed by the viewport camera. The world's clock is held."),
			TEXT("{\"type\":\"object\",\"properties\":{\"object\":{\"type\":\"string\"},\"width\":{\"type\":\"integer\",\"default\":1920},\"height\":{\"type\":\"integer\",\"default\":1080},\"distance\":{\"type\":\"number\",\"default\":2.4,\"description\":\"camera distance in object radii\"},\"console\":{\"type\":\"boolean\",\"default\":true}}}"),
			&EditorSetup);
		KamiMcpTools::Add(TEXT("editor_console"), TEXT("Type a line into the Kami console and run it there (it shows in the console's log): 'neon_clock_kami: set rate 120', 'wait 2', 'neon_clock_kami.get_state {}'."),
			TEXT("{\"type\":\"object\",\"properties\":{\"line\":{\"type\":\"string\"}},\"required\":[\"line\"]}"), &EditorConsole);
		KamiMcpTools::Add(TEXT("editor_capture"), TEXT("A PNG of the editor's main window as Slate draws it (viewport, panels, the Kami console), at the window's size. Works under -RenderOffscreen."),
			TEXT("{\"type\":\"object\",\"properties\":{\"gamma\":{\"type\":\"boolean\",\"default\":true},\"showflags\":{\"type\":\"string\",\"description\":\"e.g. Translucency=0,LensFlares=0\"}}}"), &EditorCapture);
		KamiMcpTools::Add(TEXT("editor_sequence"), TEXT("A LevelSequence with a 'Kami Twin' track on a twin: with keys, made (or remade) at path, the twin bound, a channel per control and these keys ({control: [[seconds, value, 'constant'|'linear'|'auto'], ...]}, toggles and buttons 0/1); then opened in Sequencer and put at a frame (display rate). Answers the twins' frames there."),
			TEXT("{\"type\":\"object\",\"properties\":{\"path\":{\"type\":\"string\",\"default\":\"/Game/Kami/KamiSequence\"},\"object\":{\"type\":\"string\"},\"seconds\":{\"type\":\"number\",\"default\":24},\"fps\":{\"type\":\"number\",\"default\":30},\"keys\":{\"type\":\"object\"},\"open\":{\"type\":\"boolean\",\"default\":true},\"frame\":{\"type\":\"integer\"}}}"), &EditorSequence);
		KamiMcpTools::Add(TEXT("editor_panel"), TEXT("The Kami panel as a person uses it: open it on a page, search the library, add an object to the level, choose one, play a flow live, ask which control a part works (its USD path), run a script line on the chosen object."),
			TEXT("{\"type\":\"object\",\"properties\":{\"page\":{\"type\":\"string\",\"enum\":[\"objects\",\"library\",\"flows\"]},\"search\":{\"type\":\"string\"},\"add\":{\"type\":\"string\"},\"object\":{\"type\":\"string\"},\"flow\":{\"type\":\"string\"},\"part\":{\"type\":\"string\"},\"act\":{\"type\":\"string\"},\"frame\":{\"type\":\"boolean\"}}}"),
			[](const FString& A, FString& Error) { const FString Out = KamiPanel::Drive(A, Error); return Error.IsEmpty() ? Answer({TextItem(Out)}) : FString(); });
		KamiMcpTools::Add(TEXT("editor_inspect"), TEXT("Every drawn part of a twin in the editor world: visible, material, its base material and blend mode, bounds."),
			TEXT("{\"type\":\"object\",\"properties\":{\"object\":{\"type\":\"string\"}}}"), &EditorInspect);
	}

	virtual void ShutdownModule() override
	{
		if (ISequencerModule* Sequencer = FModuleManager::GetModulePtr<ISequencerModule>("Sequencer")) Sequencer->UnRegisterTrackEditor(TrackEditor);
		for (const TCHAR* N : {TEXT("editor_setup"), TEXT("editor_console"), TEXT("editor_capture"), TEXT("editor_inspect"), TEXT("editor_sequence"), TEXT("editor_panel")}) KamiMcpTools::Remove(N);
		KamiPanel::Unregister();
		if (UObjectInitialized())
		{
			UToolMenus::UnRegisterStartupCallback(this);
			UToolMenus::UnregisterOwner(this);
		}
		if (FSlateApplication::IsInitialized()) FGlobalTabmanager::Get()->UnregisterNomadTabSpawner(ConsoleTab);
	}

private:
	void Menus()
	{
		FToolMenuOwnerScoped Owner(this);
		UToolMenu* Menu = UToolMenus::Get()->ExtendMenu(TEXT("LevelEditor.MainMenu.Tools"));
		FToolMenuSection& Section = Menu->AddSection(TEXT("Kami"), LOCTEXT("Kami", "Kami"));
		const FSlateIcon Icon(TEXT("KamiTwinsStyle"), "Kami.Icon");
		Section.AddMenuEntry(TEXT("KamiPanel"), LOCTEXT("Panel", "Kami panel"),
			LOCTEXT("PanelTip", "The kamis of this level and their controls, the library and the flows."), Icon, FUIAction(FExecuteAction::CreateStatic(&KamiPanel::Open)));
		FToolMenuEntry Button = FToolMenuEntry::InitToolBarButton(TEXT("KamiPanelButton"), FUIAction(FExecuteAction::CreateStatic(&KamiPanel::Open)),
			LOCTEXT("PanelButton", "Kami"), LOCTEXT("PanelButtonTip", "Kami: objects that work"), Icon);
		Button.StyleNameOverride = "CalloutToolbar";   // with its name
		UToolMenus::Get()->ExtendMenu(TEXT("LevelEditor.LevelEditorToolBar.User"))->FindOrAddSection(TEXT("Kami")).AddEntry(Button);
		Section.AddMenuEntry(TEXT("KamiAddTwin"), LOCTEXT("AddTwin", "Add kami twin..."),
			LOCTEXT("AddTwinTip", "Place a flexo twin package (<id>.usda) in front of the camera."), FSlateIcon(),
			FUIAction(FExecuteAction::CreateStatic(&AddTwin)));
		Section.AddMenuEntry(TEXT("KamiConsole"), LOCTEXT("Console", "Kami console"),
			LOCTEXT("ConsoleTip", "Run kami scene lines (scripts, tools, waits) on the twins of this world."), FSlateIcon(),
			FUIAction(FExecuteAction::CreateLambda([] { FGlobalTabmanager::Get()->TryInvokeTab(ConsoleTab); })));
	}
private:
	FDelegateHandle TrackEditor;
};

IMPLEMENT_MODULE(FKamiTwinEditorModule, KamiTwinEditor)

#undef LOCTEXT_NAMESPACE
