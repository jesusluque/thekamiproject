// Copyright (c) 2026 jesus luque.
#include "KamiPanel.h"
#include "KamiTwinActor.h"
#include "KamiTwinSettings.h"
#include "KamiTwinSubsystem.h"

#include "Async/Async.h"
#include "Brushes/SlateDynamicImageBrush.h"
#include "DesktopPlatformModule.h"
#include "Dom/JsonObject.h"
#include "Editor.h"
#include "Engine/Selection.h"
#include "Framework/Application/SlateApplication.h"
#include "Framework/Docking/LayoutExtender.h"
#include "Framework/Docking/TabManager.h"
#include "Framework/MultiBox/MultiBoxBuilder.h"
#include "Framework/Notifications/NotificationManager.h"
#include "HAL/FileManager.h"
#include "HAL/PlatformProcess.h"
#include "IDesktopPlatform.h"
#include "ImageCore.h"
#include "ImageUtils.h"
#include "Interfaces/IPluginManager.h"
#include "LevelEditor.h"
#include "LevelEditorViewport.h"
#include "Misc/FileHelper.h"
#include "Misc/PackageName.h"
#include "Misc/Paths.h"
#include "Misc/ScopedSlowTask.h"
#include "Modules/ModuleManager.h"
#include "ScopedTransaction.h"
#include "Serialization/JsonReader.h"
#include "Serialization/JsonSerializer.h"
#include "Serialization/JsonWriter.h"
#include "Styling/AppStyle.h"
#include "Styling/CoreStyle.h"
#include "Styling/SlateStyle.h"
#include "Styling/SlateStyleRegistry.h"
#include "ToolMenus.h"
#include "Widgets/Docking/SDockTab.h"
#include "Widgets/Images/SImage.h"
#include "Widgets/Input/SButton.h"
#include "Widgets/Input/SCheckBox.h"
#include "Widgets/Input/SComboButton.h"
#include "Widgets/Input/SSearchBox.h"
#include "Widgets/Input/SSegmentedControl.h"
#include "Widgets/Input/SSpinBox.h"
#include "Widgets/Layout/SBorder.h"
#include "Widgets/Layout/SBox.h"
#include "Widgets/Layout/SExpandableArea.h"
#include "Widgets/Layout/SScaleBox.h"
#include "Widgets/Layout/SScrollBox.h"
#include "Widgets/Layout/SUniformGridPanel.h"
#include "Widgets/Layout/SWidgetSwitcher.h"
#include "Widgets/Layout/SWrapBox.h"
#include "Widgets/Notifications/SNotificationList.h"
#include "Widgets/Notifications/SProgressBar.h"
#include "Widgets/SBoxPanel.h"
#include "Widgets/SCompoundWidget.h"
#include "Widgets/Text/STextBlock.h"
#include "Widgets/Views/SListView.h"
#include "Widgets/Views/STileView.h"

#define LOCTEXT_NAMESPACE "KamiPanel"

const FName KamiPanel::Tab(TEXT("KamiPanel"));

namespace
{
using FObject = TSharedPtr<FJsonObject>;
using FValue = TSharedPtr<FJsonValue>;

FSimpleDelegate GOpenConsole;
FDelegateHandle GProblem;
TSharedPtr<FSlateStyleSet> GStyle;
FDelegateHandle GLayout;
TWeakPtr<SDockTab> GTab;

FObject Parse(const FString& Text)
{
	FObject O;
	const TSharedRef<TJsonReader<>> R = TJsonReaderFactory<>::Create(Text);
	return FJsonSerializer::Deserialize(R, O) && O.IsValid() ? O : MakeShared<FJsonObject>();
}

FString Text(const FObject& O)
{
	FString Out;
	FJsonSerializer::Serialize(O.ToSharedRef(), TJsonWriterFactory<TCHAR, TCondensedJsonPrintPolicy<TCHAR>>::Create(&Out));
	return Out;
}

FObject Args(std::initializer_list<TPair<const TCHAR*, FString>> Pairs)
{
	FObject O = MakeShared<FJsonObject>();
	for (const TPair<const TCHAR*, FString>& P : Pairs) O->SetStringField(P.Key, P.Value);
	return O;
}

FString Str(const FObject& O, const TCHAR* Key)
{
	FString S;
	if (O.IsValid()) O->TryGetStringField(Key, S);
	return S;
}

TArray<FObject> Objects(const FObject& O, const TCHAR* Key)
{
	TArray<FObject> Out;
	const TArray<FValue>* A = nullptr;
	if (O.IsValid() && O->TryGetArrayField(Key, A))
		for (const FValue& V : *A)
			if (V.IsValid() && V->Type == EJson::Object) Out.Add(V->AsObject());
	return Out;
}

TArray<FString> Strings(const FObject& O, const TCHAR* Key)
{
	TArray<FString> Out;
	const TArray<FValue>* A = nullptr;
	if (O.IsValid() && O->TryGetArrayField(Key, A))
		for (const FValue& V : *A)
			if (V.IsValid() && V->Type == EJson::String) Out.Add(V->AsString());
	return Out;
}

FObject Sub(const FObject& O, const TCHAR* Key)
{
	const TSharedPtr<FJsonObject>* S = nullptr;
	return O.IsValid() && O->TryGetObjectField(Key, S) ? *S : FObject();
}

double Num(const FObject& O, const FString& Key, double Otherwise = 0.0)
{
	double V = Otherwise;
	if (O.IsValid()) O->TryGetNumberField(Key, V);
	return V;
}

void Tell(const FString& What, bool bFail = true)
{
	if (bFail) UE_LOG(LogTemp, Warning, TEXT("kami: %s"), *What);
	FNotificationInfo Info(FText::FromString(What.Left(400)));
	Info.ExpireDuration = bFail ? 15.f : 3.f;
	const TSharedPtr<SNotificationItem> Item = FSlateNotificationManager::Get().AddNotification(Info);
	if (Item.IsValid()) Item->SetCompletionState(bFail ? SNotificationItem::CS_Fail : SNotificationItem::CS_Success);
}

/** Frames some objects from their front, a little from above. */
void Frame(const TArray<AKamiTwinActor*>& Actors)
{
	FBox Box(ForceInit);
	for (const AKamiTwinActor* A : Actors)
		if (A) Box += A->GetComponentsBoundingBox(true);
	if (!Box.IsValid || !GCurrentLevelEditingViewportClient) return;
	const double Radius = FMath::Max(Box.GetExtent().Size(), 3.0);
	const float Yaw = Actors.Num() == 1 ? Actors[0]->GetActorRotation().Yaw : 0.f;
	const FVector Dir = FRotator(16.f, Yaw + 104.f, 0.f).Vector();   // an object's front is +y in Unreal
	const double Half = FMath::DegreesToRadians(FMath::Max(GCurrentLevelEditingViewportClient->ViewFOV, 20.f) * 0.5);
	GCurrentLevelEditingViewportClient->SetViewLocation(Box.GetCenter() + Dir * Radius / FMath::Sin(Half) * 1.15);
	GCurrentLevelEditingViewportClient->SetViewRotation((-Dir).Rotation());
	GCurrentLevelEditingViewportClient->Invalidate();
}

FString FlowsDir()
{
	const TSharedPtr<IPlugin> Plugin = IPluginManager::Get().FindPlugin(TEXT("KamiTwins"));
	return Plugin.IsValid() ? Plugin->GetBaseDir() / TEXT("Resources/flows") : FString();
}

/** The first `Bytes` of a file, where a spec.json names its object. */
FString Head(const FString& File, int64 Bytes)
{
	const TUniquePtr<FArchive> In(IFileManager::Get().CreateFileReader(*File, FILEREAD_Silent));
	if (!In) return FString();
	TArray<uint8> Data;
	Data.SetNumZeroed(int32(FMath::Min(In->TotalSize(), Bytes)) + 1);
	In->Serialize(Data.GetData(), Data.Num() - 1);
	return FString(UTF8_TO_TCHAR(reinterpret_cast<const ANSICHAR*>(Data.GetData())));
}

FString Field(const FString& Json, const TCHAR* Key)
{
	const int32 At = Json.Find(FString::Printf(TEXT("\"%s\":"), Key), ESearchCase::CaseSensitive);
	if (At == INDEX_NONE) return FString();
	const int32 Open = Json.Find(TEXT("\""), ESearchCase::CaseSensitive, ESearchDir::FromStart, At + FCString::Strlen(Key) + 3);
	FString Out;
	for (int32 I = Open + 1; Open != INDEX_NONE && I < Json.Len() && Json[I] != TEXT('"'); ++I)
	{
		if (Json[I] == TEXT('\\') && I + 1 < Json.Len()) ++I;
		Out.AppendChar(Json[I]);
	}
	return Out;
}

struct FKamiItem
{
	FString Id, Name, Category, File;
	TSharedPtr<FSlateDynamicImageBrush> Picture;
	bool bAsked = false;
};
using FItem = TSharedPtr<FKamiItem>;

struct FKamiFlowItem
{
	FString File, Title, Description;
	TArray<FString> Missing;
};
using FFlowItem = TSharedPtr<FKamiFlowItem>;

/** The object's own picture (its hero render), read and made small off the game thread. */
void AskPicture(const FItem& Item)
{
	if (Item->bAsked) return;
	Item->bAsked = true;
	const FString Dir = FPaths::GetPath(Item->File) / TEXT("renders");
	const FString File = FPaths::FileExists(Dir / TEXT("hero.png")) ? Dir / TEXT("hero.png") : Dir / TEXT("front.png");
	if (!FPaths::FileExists(File)) return;
	Async(EAsyncExecution::ThreadPool, [File, Weak = TWeakPtr<FKamiItem>(Item)] {
		if (!Weak.IsValid()) return;
		FImage Full, Small;
		if (!FImageUtils::LoadImage(*File, Full) || Full.SizeX < 1 || Full.SizeY < 1) return;
		const double Scale = 192.0 / FMath::Max(Full.SizeX, Full.SizeY);
		FImageCore::ResizeTo(Full, Small, FMath::Max(1, int32(Full.SizeX * Scale)), FMath::Max(1, int32(Full.SizeY * Scale)), ERawImageFormat::BGRA8, EGammaSpace::sRGB);
		AsyncTask(ENamedThreads::GameThread, [Weak, File, Small = MoveTemp(Small)] {
			if (const FItem To = Weak.Pin(); To.IsValid() && FSlateApplication::IsInitialized())
				To->Picture = FSlateDynamicImageBrush::CreateWithImageData(FName(*File), FVector2D(Small.SizeX, Small.SizeY), TArray<uint8>(Small.RawData));
		});
	});
}

TSharedRef<STextBlock> Note(const FText& T)
{
	return SNew(STextBlock).Text(T).AutoWrapText(true).ColorAndOpacity(FSlateColor::UseSubduedForeground());
}
}

// ---------------------------------------------------------------------------------------------------------- the panel
class SKamiPanel : public SCompoundWidget
{
public:
	SLATE_BEGIN_ARGS(SKamiPanel) {}
	SLATE_END_ARGS()

	static TWeakPtr<SKamiPanel> Now;

	void Construct(const FArguments&)
	{
		Now = SharedThis(this);
		ChildSlot
		[
			SNew(SBorder).BorderImage(FAppStyle::GetBrush("Brushes.Panel")).Padding(0)
			[
				SNew(SVerticalBox)
				+ SVerticalBox::Slot().AutoHeight().Padding(8, 8, 8, 6)
				[
					SNew(SHorizontalBox)
					+ SHorizontalBox::Slot().FillWidth(1.f)
					[
						SAssignNew(Pages, SSegmentedControl<int32>)
						.Value_Lambda([this] { return Page; })
						.OnValueChanged_Lambda([this](int32 P) { Show(P); })
						+ SSegmentedControl<int32>::Slot(0).Text(LOCTEXT("Objects", "Objects")).ToolTip(LOCTEXT("ObjectsTip", "The kamis in this level: work them, link them, watch them"))
						+ SSegmentedControl<int32>::Slot(1).Text(LOCTEXT("Library", "Library")).ToolTip(LOCTEXT("LibraryTip", "Every object in your packages folder"))
						+ SSegmentedControl<int32>::Slot(2).Text(LOCTEXT("Flows", "Flows")).ToolTip(LOCTEXT("FlowsTip", "Several objects linked, each with its script, played on one clock"))
					]
					+ SHorizontalBox::Slot().AutoWidth().Padding(6, 0, 0, 0)
					[
						SNew(SButton).ButtonStyle(FAppStyle::Get(), "SimpleButton").VAlign(VAlign_Center)
						.Text(LOCTEXT("Console", "Console")).ToolTipText(LOCTEXT("ConsoleTip", "Scripts and tools by hand, a line at a time"))
						.OnClicked_Lambda([] { GOpenConsole.ExecuteIfBound(); return FReply::Handled(); })
					]
				]
				+ SVerticalBox::Slot().FillHeight(1.f)
				[
					SAssignNew(Switcher, SWidgetSwitcher)
					+ SWidgetSwitcher::Slot()[SAssignNew(ObjectBox, SBox)]
					+ SWidgetSwitcher::Slot()[LibraryPage()]
					+ SWidgetSwitcher::Slot()[FlowsPage()]
				]
			]
		];
		Scan();
		Rebuild();
		RegisterActiveTimer(0.12f, FWidgetActiveTimerDelegate::CreateSP(this, &SKamiPanel::Poll));
	}

	void Show(int32 P)
	{
		Page = P;
		Switcher->SetActiveWidgetIndex(P);
		if (P != 0) Scan();
	}

	// ---- what happens
	bool Ask(const TCHAR* Method, const FObject& A, FObject& Out)
	{
		UKamiTwinSubsystem* S = KamiPanel::Twins();
		FString R;
		if (!S || !S->Call(Method, Text(A), R))
		{
			Tell(R.IsEmpty() ? TEXT("no world") : R);
			return false;
		}
		Out = Parse(R);
		return true;
	}

	/** A script line on the object now: the running clock plays it; a held one moves on just enough to show it. */
	void Act(const FString& Script)
	{
		UKamiTwinSubsystem* S = KamiPanel::Twins();
		FObject R;
		if (!S) return;
		if (S->bLive) Ask(TEXT("schedule"), Args({{TEXT("object"), Id}, {TEXT("script"), TEXT("+0 ") + Script}}), R);
		else Tool(TEXT("run_script"), {{TEXT("script"), TEXT("+0 ") + Script}}, 0.3);
		Refresh();
	}

	bool Tool(const TCHAR* Name, std::initializer_list<TPair<const TCHAR*, FString>> A, double Settle = -1.0)
	{
		FObject Call = Args({{TEXT("object"), Id}, {TEXT("name"), Name}}), Inner = Args(A), R;
		if (Settle >= 0.0) Inner->SetNumberField(TEXT("settle"), Settle);
		Call->SetObjectField(TEXT("arguments"), Inner);
		return Ask(TEXT("tool"), Call, R);
	}

	void Advance(double Seconds)
	{
		FObject A = MakeShared<FJsonObject>(), R;
		A->SetNumberField(TEXT("seconds"), Seconds);
		Ask(TEXT("step"), A, R);
		Refresh();
	}

	void Choose(const FString& Which)
	{
		Id = Which;
		if (UKamiTwinSubsystem* S = KamiPanel::Twins())
			if (AKamiTwinActor* A = S->ActorOf(Id); A && GEditor && !GEditor->PlayWorld && !A->IsSelected())
			{
				GEditor->SelectNone(false, true);
				GEditor->SelectActor(A, true, true);
			}
		Rebuild();
	}

	void Remove()
	{
		UKamiTwinSubsystem* S = KamiPanel::Twins();
		AKamiTwinActor* A = S ? S->ActorOf(Id) : nullptr;
		if (!A) return;
		if (GEditor->PlayWorld) { A->Destroy(); return; }
		const FScopedTransaction Undo(LOCTEXT("RemoveKami", "Remove kami"));
		GEditor->SelectNone(false, true);
		A->GetWorld()->EditorDestroyActor(A, true);
	}

	/** Why it does not play, or nothing. */
	FString Play(const FString& File)
	{
		UKamiTwinSubsystem* S = KamiPanel::Twins();
		if (!S) return TEXT("no world");
		FScopedSlowTask Slow(1.f, LOCTEXT("FlowOpening", "Opening the flow's objects..."));
		Slow.MakeDialog();
		FString Error;
		Slow.EnterProgressFrame(1.f);
		if (!S->PlayFlow(File, FVector::ZeroVector, Error)) { Tell(Error); Rebuild(); return Error; }
		FString R;
		TArray<AKamiTwinActor*> In;
		for (const FString& T : S->TwinIds())
			if (S->Call(TEXT("panel"), Text(Args({{TEXT("object"), T}})), R))
			{
				const TArray<FString> Of = Strings(Sub(Parse(R), TEXT("flow")), TEXT("objects"));
				if (Of.Num() && In.Num() == 0) Id = Of.Last();
				if (Of.Contains(T)) In.Add(S->ActorOf(T));
			}
		Frame(In);
		Rebuild();
		return FString();
	}

	FString Id;           ///< the object the panel shows
	FString Part;         ///< the control of the part selected in the viewport

private:
	// ---- the state the widgets read, several times a second
	EActiveTimerReturnType Poll(double, float)
	{
		UKamiTwinSubsystem* S = KamiPanel::Twins();
		FString Sig;
		if (S)
		{
			const TArray<FString> Ids = S->TwinIds();
			if (!Ids.Contains(Id)) Id = Ids.Num() ? Ids.Last() : FString();
			Sig = FString::Join(Ids, TEXT(",")) + TEXT("|") + Id;
			Picked(S);
		}
		if (Sig != Shape) Rebuild();
		else Refresh();
		return EActiveTimerReturnType::Continue;
	}

	/** The selection in the viewport chooses the object, and the part its control. */
	void Picked(UKamiTwinSubsystem* S)
	{
		if (!GEditor || GEditor->PlayWorld) return;
		const USceneComponent* C = GEditor->GetSelectedComponentCount() == 1 ? GEditor->GetSelectedComponents()->GetTop<USceneComponent>() : nullptr;
		const AKamiTwinActor* A = GEditor->GetSelectedActorCount() == 1 ? GEditor->GetSelectedActors()->GetTop<AKamiTwinActor>() : nullptr;
		if (A != LastActor.Get()) { LastActor = const_cast<AKamiTwinActor*>(A); if (A && !A->TwinId.IsEmpty()) Id = A->TwinId; }
		if (C == LastPart.Get()) return;
		LastPart = const_cast<USceneComponent*>(C);
		FString Of;
		Part = C ? S->ControlOf(C, Of) : FString();
		if (!Part.IsEmpty() && bTouch) { Id = Of; Rebuild(); Work(Part); }
	}

	void Refresh()
	{
		UKamiTwinSubsystem* S = KamiPanel::Twins();
		FString R;
		if (!S || Id.IsEmpty() || !S->Call(TEXT("panel"), Text(Args({{TEXT("object"), Id}})), R)) { State.Reset(); return; }
		State = Parse(R);
		Driven = TSet<FString>(Strings(State, TEXT("driven")));
		Values = Sub(State, TEXT("controls"));
		States = Sub(State, TEXT("states"));
		Flow = Sub(State, TEXT("flow"));
		const double T = Num(State, TEXT("t"));
		if (T != LastT && GEditor && !GEditor->PlayWorld) GEditor->RedrawLevelEditingViewports(false);   // a viewport that is not in real time
		LastT = T;
	}

	/** A click on a control's part: a key is pressed, a switch flipped, a knob goes to its other end. */
	void Work(const FString& Control)
	{
		for (const FObject& C : Objects(Card, TEXT("controls")))
			if (Str(C, TEXT("id")) == Control)
			{
				const FString Kind = Str(C, TEXT("kind"));
				if (Kind == TEXT("button")) Act(TEXT("press ") + Control);
				else if (Kind == TEXT("toggle")) Act(TEXT("toggle ") + Control);
				else
				{
					const TArray<FValue>& R = C->GetArrayField(TEXT("range"));
					const double Lo = R[0]->AsNumber(), Hi = R[1]->AsNumber();
					Act(FString::Printf(TEXT("set %s %s over 0.4"), *Control, *FString::SanitizeFloat(Num(Values, Control) < (Lo + Hi) / 2 ? Hi : Lo)));
				}
			}
	}

	TSharedRef<SWidget> Section(const FText& Title, const TSharedRef<SWidget>& Body, bool bClosed = false)
	{
		const FString Key = Title.ToString();
		return SNew(SExpandableArea)
			.InitiallyCollapsed(Closed.Contains(Key) ? Closed[Key] : bClosed)
			.OnAreaExpansionChanged_Lambda([this, Key](bool bOpen) { Closed.Add(Key, !bOpen); })
			.BorderImage(FAppStyle::GetBrush("Brushes.Header")).BodyBorderImage(FAppStyle::GetBrush("Brushes.Recessed"))
			.HeaderPadding(FMargin(4, 3)).Padding(FMargin(8, 6))
			.HeaderContent()[SNew(STextBlock).Text(Title).Font(FAppStyle::GetFontStyle("SmallFontBold"))]
			.BodyContent()[Body];
	}

	TSharedRef<SWidget> Small(const FText& Label, const FText& Tip, TFunction<void()> Do)
	{
		return SNew(SButton).Text(Label).ToolTipText(Tip).HAlign(HAlign_Center).VAlign(VAlign_Center)
			.OnClicked_Lambda([Do] { Do(); return FReply::Handled(); });
	}

	void Rebuild()
	{
		UKamiTwinSubsystem* S = KamiPanel::Twins();
		const TArray<FString> Ids = S ? S->TwinIds() : TArray<FString>();
		if (!Ids.Contains(Id)) Id = Ids.Num() ? Ids.Last() : FString();
		Shape = S ? FString::Join(Ids, TEXT(",")) + TEXT("|") + Id : FString();
		if (Id.IsEmpty())
		{
			State.Reset();
			ObjectBox->SetContent(
				SNew(SVerticalBox)
				+ SVerticalBox::Slot().FillHeight(1.f).VAlign(VAlign_Center).HAlign(HAlign_Center).Padding(24)
				[
					SNew(SVerticalBox)
					+ SVerticalBox::Slot().AutoHeight().HAlign(HAlign_Center)[SNew(STextBlock).Text(LOCTEXT("Empty", "No kamis in this level yet")).Font(FCoreStyle::GetDefaultFontStyle("Bold", 12))]
					+ SVerticalBox::Slot().AutoHeight().HAlign(HAlign_Center).Padding(0, 6, 0, 12)[Note(LOCTEXT("EmptyMore", "Take one from the library, or play a flow."))]
					+ SVerticalBox::Slot().AutoHeight().HAlign(HAlign_Center)
					[
						SNew(SButton).ButtonStyle(FAppStyle::Get(), "PrimaryButton").Text(LOCTEXT("Browse", "Browse the library"))
						.OnClicked_Lambda([this] { Show(1); return FReply::Handled(); })
					]
				]);
			return;
		}
		FObject Got;
		if (!Ask(TEXT("card"), Args({{TEXT("object"), Id}}), Got)) return;
		Card = Got;
		Refresh();

		const TSharedRef<SWrapBox> Tabs = SNew(SWrapBox).UseAllottedSize(true).InnerSlotPadding(FVector2D(4, 4));
		for (const FString& T : Ids)
			Tabs->AddSlot()
			[
				SNew(SCheckBox).Style(FAppStyle::Get(), "ToggleButtonCheckbox").Padding(FMargin(8, 3))
				.IsChecked_Lambda([this, T] { return T == Id ? ECheckBoxState::Checked : ECheckBoxState::Unchecked; })
				.OnCheckStateChanged_Lambda([this, T](ECheckBoxState) { Choose(T); })
				[SNew(STextBlock).Text(FText::FromString(NameOf(T))).ToolTipText(FText::FromString(T))]
			];

		const TSharedRef<SScrollBox> Body = SNew(SScrollBox);
		const auto Put = [&Body](const TSharedRef<SWidget>& W) { Body->AddSlot().Padding(0, 0, 0, 2)[W]; };
		Put(Section(LOCTEXT("Controls", "Controls"), Controls()));
		if (Objects(Card, TEXT("variants")).Num()) Put(Section(LOCTEXT("Finish", "Finish"), Finishes()));
		if (Objects(Card, TEXT("examples")).Num()) Put(Section(LOCTEXT("Examples", "Try it"), Examples()));
		FObject Got2;
		if (Ask(TEXT("sockets"), Args({{TEXT("object"), Id}}), Got2) && Objects(Got2, TEXT("sockets")).Num())
			Put(Section(LOCTEXT("Connections", "Connections"), Sockets(Got2)));
		Put(Section(LOCTEXT("States", "States"), StateTable(), true));

		ObjectBox->SetContent(
			SNew(SVerticalBox)
			+ SVerticalBox::Slot().AutoHeight().Padding(8, 0, 8, 6)[Tabs]
			+ SVerticalBox::Slot().AutoHeight().Padding(8, 0, 8, 6)
			[
				SNew(SBorder).BorderImage(FAppStyle::GetBrush("Brushes.Recessed")).Padding(FMargin(10, 8))
				[
					SNew(SVerticalBox)
					+ SVerticalBox::Slot().AutoHeight()[SNew(STextBlock).Text(FText::FromString(NameOf(Id))).Font(FCoreStyle::GetDefaultFontStyle("Bold", 13)).AutoWrapText(true)]
					+ SVerticalBox::Slot().AutoHeight().Padding(0, 4, 0, 0)
					[
						SNew(STextBlock).AutoWrapText(true).Text_Lambda([this] { return FText::FromString(FString::Join(Strings(State, TEXT("readout")), TEXT("\n"))); })
					]
				]
			]
			+ SVerticalBox::Slot().AutoHeight().Padding(8, 0, 8, 6)[Clock()]
			+ SVerticalBox::Slot().AutoHeight().Padding(8, 0, 8, 6)[Placed()]
			+ SVerticalBox::Slot().FillHeight(1.f)[Body]);
	}

	TSharedRef<SWidget> Clock()
	{
		return SNew(SVerticalBox)
			+ SVerticalBox::Slot().AutoHeight()
			[
				SNew(SHorizontalBox)
				+ SHorizontalBox::Slot().AutoWidth()
				[
					SNew(SButton).ButtonStyle(FAppStyle::Get(), "PrimaryButton").ToolTipText(LOCTEXT("LiveTip", "The clock follows real time, or waits for you"))
					.Text_Lambda([] { const UKamiTwinSubsystem* S = KamiPanel::Twins(); return S && S->bLive ? LOCTEXT("Pause", "Pause") : LOCTEXT("Play", "Play"); })
					.OnClicked_Lambda([] { if (UKamiTwinSubsystem* S = KamiPanel::Twins()) S->bLive = !S->bLive; return FReply::Handled(); })
				]
				+ SHorizontalBox::Slot().AutoWidth().VAlign(VAlign_Center).Padding(8, 0)
				[SNew(SBox).MinDesiredWidth(58)[SNew(STextBlock).Text_Lambda([this] { return FText::FromString(FString::Printf(TEXT("%.2f s"), Num(State, TEXT("t")))); })]]
				+ SHorizontalBox::Slot().FillWidth(1.f).VAlign(VAlign_Center)
				[
					SNew(SSpinBox<float>).MinValue(0.05f).MaxValue(20.f).MinSliderValue(0.1f).MaxSliderValue(4.f).MaxFractionalDigits(2).ToolTipText(LOCTEXT("SpeedTip", "Speed: 1 is real time"))
					.Value_Lambda([] { const UKamiTwinSubsystem* S = KamiPanel::Twins(); return S ? S->Speed : 1.f; })
					.OnValueChanged_Lambda([](float V) { if (UKamiTwinSubsystem* S = KamiPanel::Twins()) S->Speed = V; })
				]
			]
			+ SVerticalBox::Slot().AutoHeight().Padding(0, 6, 0, 0)
			[
				SNew(SHorizontalBox).Visibility_Lambda([this] { return Flow.IsValid() ? EVisibility::Visible : EVisibility::Collapsed; })
				+ SHorizontalBox::Slot().FillWidth(1.f).VAlign(VAlign_Center)
				[
					SNew(SVerticalBox)
					+ SVerticalBox::Slot().AutoHeight()[SNew(SProgressBar).Percent_Lambda([this] { return float(FMath::Clamp(Num(Flow, TEXT("t")) / FMath::Max(Num(Flow, TEXT("end"), 1), 0.01), 0.0, 1.0)); })]
					+ SVerticalBox::Slot().AutoHeight().Padding(0, 2)
					[
						SNew(STextBlock).ColorAndOpacity(FSlateColor::UseSubduedForeground()).Text_Lambda([this] {
							bool bDone = false;
							if (Flow.IsValid()) Flow->TryGetBoolField(TEXT("done"), bDone);
							return bDone ? LOCTEXT("FlowDone", "The flow has finished") : FText::FromString(Str(Flow, TEXT("act")));
						})
					]
				]
				+ SHorizontalBox::Slot().AutoWidth().Padding(4, 0, 0, 0)[Small(LOCTEXT("StopFlow", "End flow"), LOCTEXT("StopFlowTip", "Let go of the flow's script; the objects stay as they are"), [this] { FObject R; Ask(TEXT("flow_stop"), MakeShared<FJsonObject>(), R); Refresh(); })]
			];
	}

	TSharedRef<SWidget> Placed()
	{
		return SNew(SWrapBox).UseAllottedSize(true).InnerSlotPadding(FVector2D(3, 3))
			+ SWrapBox::Slot()[Small(LOCTEXT("Step01", "+0.1"), LOCTEXT("Step01Tip", "A tenth of a second on"), [this] { Advance(0.1); })]
			+ SWrapBox::Slot()[Small(LOCTEXT("Step1", "+1"), LOCTEXT("Step1Tip", "A second on"), [this] { Advance(1); })]
			+ SWrapBox::Slot()[Small(LOCTEXT("Step10", "+10"), LOCTEXT("Step10Tip", "Ten seconds on"), [this] { Advance(10); })]
			+ SWrapBox::Slot()[Small(LOCTEXT("Reset", "Reset"), LOCTEXT("ResetTip", "Every kami as it came out of the box, at t = 0. Links stay"), [this] { Tool(TEXT("reset"), {}); Refresh(); })]
			+ SWrapBox::Slot()[Small(LOCTEXT("Frame", "Frame"), LOCTEXT("FrameTip", "Bring the camera to it"), [this] { if (UKamiTwinSubsystem* S = KamiPanel::Twins()) if (AKamiTwinActor* A = S->ActorOf(Id)) Frame({A}); })]
			+ SWrapBox::Slot()[Small(LOCTEXT("Sequencer", "Animate"), LOCTEXT("SequencerTip", "A new Level Sequence with a track that keyframes this object's controls"), [this] { Sequence(); })]
			+ SWrapBox::Slot()[Small(LOCTEXT("Remove", "Remove"), LOCTEXT("RemoveTip", "Take it out of the level (Undo brings it back)"), [this] { Remove(); })]
			+ SWrapBox::Slot().VAlign(VAlign_Center).Padding(4, 0, 0, 0)
			[
				SNew(SCheckBox).ToolTipText(LOCTEXT("TouchTip", "A click on a key, a switch or a knob in the viewport works it. The first click selects the object, the next ones its parts"))
				.IsChecked_Lambda([this] { return bTouch ? ECheckBoxState::Checked : ECheckBoxState::Unchecked; })
				.OnCheckStateChanged_Lambda([this](ECheckBoxState C) { bTouch = C == ECheckBoxState::Checked; })
				[SNew(STextBlock).Text(LOCTEXT("Touch", "Click works parts"))]
			];
	}

	void Sequence()
	{
		FString Path;
		for (int32 N = 1;; ++N)
		{
			Path = FString::Printf(TEXT("/Game/Kami/%s_Sequence%s"), *Id, N > 1 ? *FString::FromInt(N) : TEXT(""));
			if (!FPackageName::DoesPackageExist(Path) && !FindPackage(nullptr, *Path)) break;
		}
		FObject A = Args({{TEXT("object"), Id}, {TEXT("path"), Path}});
		A->SetNumberField(TEXT("seconds"), 10);
		A->SetObjectField(TEXT("keys"), MakeShared<FJsonObject>());
		FString Error;
		KamiPanel::Sequence(Text(A), Error);
		if (Error.IsEmpty()) Tell(Path + TEXT(" is open in Sequencer: add keys on the object's Kami Twin track"), false);
		else Tell(Error);
	}

	TSharedRef<SWidget> Controls()
	{
		const TSharedRef<SVerticalBox> Box = SNew(SVerticalBox);
		const TSharedRef<SWrapBox> Keys = SNew(SWrapBox).UseAllottedSize(true).InnerSlotPadding(FVector2D(3, 3));
		int32 KeyCount = 0;
		for (const FObject& C : Objects(Card, TEXT("controls")))
		{
			const FString Cid = Str(C, TEXT("id")), Kind = Str(C, TEXT("kind")), Label = Str(C, TEXT("label"));
			const TArray<FValue>& R = C->GetArrayField(TEXT("range"));
			const double Lo = FMath::Min(R[0]->AsNumber(), R[1]->AsNumber()), Hi = FMath::Max(R[0]->AsNumber(), R[1]->AsNumber());
			const FText Tip = FText::FromString(Str(C, TEXT("desc")).IsEmpty() ? Cid : Str(C, TEXT("desc")) + TEXT("\n(") + Cid + TEXT(")"));
			const auto Free = [this, Cid] { return !Driven.Contains(Cid); };
			const auto Glow = [this, Cid]() -> FSlateColor { return Part == Cid ? FSlateColor(FLinearColor(1.f, 0.72f, 0.2f)) : FSlateColor(FLinearColor::White); };
			if (Kind == TEXT("button"))
			{
				++KeyCount;
				Keys->AddSlot()
				[
					SNew(SBox).MinDesiredWidth(46)
					[
						SNew(SButton).HAlign(HAlign_Center).ToolTipText(FText::Format(LOCTEXT("KeyTip", "{0}\nShift: hold it for 2 s"), Tip)).IsEnabled_Lambda(Free)
						.ButtonColorAndOpacity_Lambda(Glow)
						.OnClicked_Lambda([this, Cid] {
							Act((FSlateApplication::Get().GetModifierKeys().IsShiftDown() ? TEXT("hold ") + Cid + TEXT(" 2") : TEXT("press ") + Cid));
							return FReply::Handled();
						})
						[
							SNew(STextBlock).Text(FText::FromString(Label))
							.ColorAndOpacity_Lambda([this, Cid]() -> FSlateColor { return Num(Values, Cid) > 0.5 ? FSlateColor(FLinearColor(0.35f, 0.8f, 1.f)) : FSlateColor::UseForeground(); })
						]
					]
				];
				continue;
			}
			TSharedRef<SWidget> Worked = SNullWidget::NullWidget;
			if (Kind == TEXT("toggle"))
			{
				Worked = SNew(SCheckBox).IsEnabled_Lambda(Free)
					.IsChecked_Lambda([this, Cid, Lo, Hi] { return Num(Values, Cid) > (Lo + Hi) / 2 ? ECheckBoxState::Checked : ECheckBoxState::Unchecked; })
					.OnCheckStateChanged_Lambda([this, Cid, Lo, Hi](ECheckBoxState On) { Act(FString::Printf(TEXT("set %s %s"), *Cid, *FString::SanitizeFloat(On == ECheckBoxState::Checked ? Hi : Lo))); });
			}
			else
			{
				Worked = SNew(SSpinBox<double>).IsEnabled_Lambda(Free).MinValue(Lo).MaxValue(Hi).MinSliderValue(Lo).MaxSliderValue(Hi).MaxFractionalDigits(3)
					.Value_Lambda([this, Cid] { return Dragged == Cid ? DragValue : Num(Values, Cid); })
					.OnBeginSliderMovement_Lambda([this, Cid] { Dragged = Cid; DragValue = Num(Values, Cid); })
					.OnValueChanged_Lambda([this, Cid](double V) {
						if (Dragged != Cid || FMath::IsNearlyEqual(V, DragValue, 1e-9)) return;
						DragValue = V;
						Act(FString::Printf(TEXT("set %s %s"), *Cid, *FString::SanitizeFloat(V)));
					})
					.OnEndSliderMovement_Lambda([this](double) { Dragged.Reset(); })
					.OnValueCommitted_Lambda([this, Cid](double V, ETextCommit::Type) {
						if (!FMath::IsNearlyEqual(V, Num(Values, Cid), 1e-6)) Act(FString::Printf(TEXT("set %s %s"), *Cid, *FString::SanitizeFloat(V)));
					});
			}
			Box->AddSlot().AutoHeight().Padding(0, 2)
			[
				SNew(SHorizontalBox).ToolTipText(Tip)
				+ SHorizontalBox::Slot().FillWidth(0.42f).VAlign(VAlign_Center).Padding(0, 0, 6, 0)
				[
					SNew(STextBlock).Text_Lambda([this, Cid, Label] { return FText::FromString(Driven.Contains(Cid) ? Label + TEXT(" (linked)") : Label); }).OverflowPolicy(ETextOverflowPolicy::Ellipsis)
					.ColorAndOpacity_Lambda([this, Cid]() -> FSlateColor { return Part == Cid ? FSlateColor(FLinearColor(1.f, 0.72f, 0.2f)) : FSlateColor::UseForeground(); })
				]
				+ SHorizontalBox::Slot().FillWidth(0.58f)[Worked]
			];
		}
		if (KeyCount) Box->InsertSlot(0).AutoHeight().Padding(0, 0, 0, 4)[Keys];
		if (Objects(Card, TEXT("controls")).Num() == 0) Box->AddSlot().AutoHeight()[Note(LOCTEXT("NoControls", "Nothing to work by hand: it does its job through its connections."))];
		return Box;
	}

	TSharedRef<SWidget> Finishes()
	{
		const TSharedRef<SWrapBox> Box = SNew(SWrapBox).UseAllottedSize(true).InnerSlotPadding(FVector2D(3, 3));
		for (const FObject& V : Objects(Card, TEXT("variants")))
		{
			const FString Slug = Str(V, TEXT("slug"));
			Box->AddSlot()
			[
				SNew(SCheckBox).Style(FAppStyle::Get(), "ToggleButtonCheckbox").Padding(FMargin(8, 3))
				.IsChecked_Lambda([this, Slug] { return Str(State, TEXT("variant")) == Slug ? ECheckBoxState::Checked : ECheckBoxState::Unchecked; })
				.OnCheckStateChanged_Lambda([this, Slug](ECheckBoxState) { Tool(TEXT("set_variant"), {{TEXT("name"), Slug}}); Refresh(); })
				[SNew(STextBlock).Text(FText::FromString(Str(V, TEXT("name"))))]
			];
		}
		return Box;
	}

	TSharedRef<SWidget> Examples()
	{
		const TSharedRef<SVerticalBox> Box = SNew(SVerticalBox);
		int32 N = 0;
		for (const FObject& E : Objects(Card, TEXT("examples")))
		{
			if (++N > 8) break;
			const FString Script = Str(E, TEXT("script"));
			Box->AddSlot().AutoHeight().Padding(0, 1)
			[
				SNew(SButton).ButtonStyle(FAppStyle::Get(), "SimpleButton").HAlign(HAlign_Left).ToolTipText(FText::FromString(Script))
				.OnClicked_Lambda([this, Script] {
					if (UKamiTwinSubsystem* S = KamiPanel::Twins())
					{
						Tool(TEXT("reset"), {});       // an example starts from the object as it comes
						S->bLive = true;
						FObject R;
						Ask(TEXT("schedule"), Args({{TEXT("object"), Id}, {TEXT("script"), Script}}), R);
					}
					return FReply::Handled();
				})
				[SNew(STextBlock).Text(FText::FromString(Str(E, TEXT("title")).Replace(TEXT("\n"), TEXT("; ")))).OverflowPolicy(ETextOverflowPolicy::Ellipsis)]
			];
		}
		return Box;
	}

	TSharedRef<SWidget> Sockets(const FObject& Got)
	{
		const TSharedRef<SVerticalBox> Box = SNew(SVerticalBox);
		for (const FObject& P : Objects(Got, TEXT("sockets")))
		{
			const FString Name = Str(P, TEXT("name")), From = Str(P, TEXT("from")), Me = Id + TEXT(".") + Name;
			const bool bIn = Str(P, TEXT("direction")) == TEXT("in");
			TSharedRef<SWidget> Right = SNullWidget::NullWidget;
			if (!bIn)
			{
				const TArray<FString> To = Strings(P, TEXT("to"));
				Right = Note(FText::FromString(To.Num() ? TEXT("feeds ") + FString::Join(To, TEXT(", ")) : TEXT("out")));
			}
			else if (!From.IsEmpty())
				Right = SNew(SHorizontalBox)
					+ SHorizontalBox::Slot().FillWidth(1.f).VAlign(VAlign_Center)[SNew(STextBlock).Text(FText::FromString(From)).OverflowPolicy(ETextOverflowPolicy::Ellipsis)]
					+ SHorizontalBox::Slot().AutoWidth()[Small(LOCTEXT("Unplug", "Unplug"), LOCTEXT("UnplugTip", "Take the cable out"), [this, Me] { FObject R; Ask(TEXT("twin_disconnect"), Args({{TEXT("to"), Me}}), R); Rebuild(); })];
			else if (const TArray<FString> Options = Strings(P, TEXT("options")); Options.Num())
				Right = SNew(SComboButton).ButtonContent()[SNew(STextBlock).Text(LOCTEXT("Plug", "Plug in..."))]
					.OnGetMenuContent_Lambda([this, Options, Me] {
						FMenuBuilder Menu(true, nullptr);
						for (const FString& O : Options)
							Menu.AddMenuEntry(FText::FromString(O), FText::GetEmpty(), FSlateIcon(), FUIAction(FExecuteAction::CreateSPLambda(this, [this, O, Me] {
								FObject R;
								Ask(TEXT("twin_connect"), Args({{TEXT("from"), O}, {TEXT("to"), Me}}), R);
								Rebuild();
							})));
						return Menu.MakeWidget();
					});
			else Right = Note(LOCTEXT("NothingFits", "nothing in the level fits"));
			Box->AddSlot().AutoHeight().Padding(0, 2)
			[
				SNew(SHorizontalBox).ToolTipText(FText::FromString(Str(P, TEXT("desc")) + TEXT("\n(") + Str(P, TEXT("kind")) + TEXT(")")))
				+ SHorizontalBox::Slot().FillWidth(0.42f).VAlign(VAlign_Center).Padding(0, 0, 6, 0)[SNew(STextBlock).Text(FText::FromString(Name)).OverflowPolicy(ETextOverflowPolicy::Ellipsis)]
				+ SHorizontalBox::Slot().FillWidth(0.58f).VAlign(VAlign_Center)[Right]
			];
		}
		return Box;
	}

	TSharedRef<SWidget> StateTable()
	{
		const TSharedRef<SVerticalBox> Box = SNew(SVerticalBox);
		for (const FObject& X : Objects(Card, TEXT("states")))
		{
			const FString Sid = Str(X, TEXT("id")), Unit = Str(X, TEXT("unit"));
			Box->AddSlot().AutoHeight().Padding(0, 1)
			[
				SNew(SHorizontalBox).ToolTipText(FText::FromString(Str(X, TEXT("desc"))))
				+ SHorizontalBox::Slot().FillWidth(0.55f)[SNew(STextBlock).Text(FText::FromString(Sid)).ColorAndOpacity(FSlateColor::UseSubduedForeground()).OverflowPolicy(ETextOverflowPolicy::Ellipsis)]
				+ SHorizontalBox::Slot().FillWidth(0.45f)
				[
					SNew(STextBlock).Text_Lambda([this, Sid, Unit] {
						double V = 0.0;
						const bool bHas = States.IsValid() && States->TryGetNumberField(Sid, V);
						return FText::FromString(bHas ? FString::Printf(TEXT("%.6g %s"), V, *Unit).TrimEnd() : FString(TEXT("-")));
					})
				]
			];
		}
		return Box;
	}

	// ---- the library
	FString NameOf(const FString& Which) const
	{
		const FItem* I = All.FindByPredicate([&Which](const FItem& X) { return X->Id == Which; });
		return I ? (*I)->Name : Which;
	}

	void Scan()
	{
		const FString Dir = GetDefault<UKamiTwinSettings>()->Packages();
		if (Dir != Folder || All.Num() == 0)
		{
			Folder = Dir;
			All.Reset();
			TArray<FString> Dirs;
			if (!Dir.IsEmpty()) IFileManager::Get().FindFiles(Dirs, *(Dir / TEXT("*")), false, true);
			for (const FString& D : Dirs)
			{
				const FString File = Dir / D / (D + TEXT(".usda"));
				if (!FPaths::FileExists(File)) continue;
				const FString Spec = Head(Dir / D / TEXT("spec.json"), 2048);
				FItem I = MakeShared<FKamiItem>();
				I->Id = D; I->File = File; I->Name = Field(Spec, TEXT("name")); I->Category = Field(Spec, TEXT("category"));
				if (I->Name.IsEmpty()) I->Name = D;
				All.Add(I);
			}
			All.Sort([](const FItem& A, const FItem& B) { return A->Name < B->Name; });
		}
		Flows.Reset();
		FString Index;
		FFileHelper::LoadFileToString(Index, *(FlowsDir() / TEXT("index.json")));
		for (const FObject& F : Objects(Parse(Index), TEXT("flows")))
		{
			FFlowItem I = MakeShared<FKamiFlowItem>();
			I->File = FlowsDir() / Str(F, TEXT("file")); I->Title = Str(F, TEXT("title")); I->Description = Str(F, TEXT("description"));
			for (const FString& T : Strings(F, TEXT("twins")))
				if (!All.ContainsByPredicate([&T](const FItem& X) { return X->Id == T; })) I->Missing.Add(T);
			Flows.Add(I);
		}
		Flows.StableSort([](const FFlowItem& A, const FFlowItem& B) { return A->Missing.Num() == 0 && B->Missing.Num() > 0; });
		if (FlowList.IsValid()) FlowList->RequestListRefresh();
		Filter();
	}

	void Filter()
	{
		Shown.Reset();
		TArray<FString> Words;
		Query.ParseIntoArrayWS(Words);
		for (const FItem& I : All)
		{
			const FString In = I->Name + TEXT(" ") + I->Id + TEXT(" ") + I->Category;
			if (!Words.ContainsByPredicate([&In](const FString& W) { return !In.Contains(W); })) Shown.Add(I);
		}
		if (Tiles.IsValid()) Tiles->RequestListRefresh();
	}

public:
	void Search(const FString& Q) { Query = Q; Filter(); if (SearchBox.IsValid()) SearchBox->SetText(FText::FromString(Q)); }
	int32 Count() const { return Shown.Num(); }

private:
	void AddItem(const FItem& I)
	{
		if (!I.IsValid()) return;
		if (KamiPanel::Add(I->File)) { Id = I->Id; Show(0); Rebuild(); }
	}

	void PickFolder()
	{
		FString Dir;
		if (!FDesktopPlatformModule::Get()->OpenDirectoryDialog(FSlateApplication::Get().FindBestParentWindowHandleForDialogs(AsShared()),
				TEXT("The folder of kami packages (<id>/<id>.usda)"), Folder, Dir)) return;
		UKamiTwinSettings* Settings = GetMutableDefault<UKamiTwinSettings>();
		Settings->PackagesDir.Path = Dir;
		Settings->SaveConfig();
		All.Reset();
		Scan();
		Rebuild();
		if (All.Num() == 0) Tell(TEXT("no packages in ") + Folder + TEXT(": a package is a folder <id> with its <id>.usda"));
	}

	TSharedRef<SWidget> LibraryPage()
	{
		return SNew(SVerticalBox)
			+ SVerticalBox::Slot().AutoHeight().Padding(8, 0, 8, 6)
			[
				SNew(SHorizontalBox)
				+ SHorizontalBox::Slot().FillWidth(1.f)
				[
					SAssignNew(SearchBox, SSearchBox).HintText(LOCTEXT("SearchHint", "Search: a name, a maker, a kind"))
					.OnTextChanged_Lambda([this](const FText& T) { Query = T.ToString(); Filter(); })
				]
				+ SHorizontalBox::Slot().AutoWidth().Padding(4, 0, 0, 0)[Small(LOCTEXT("Folder", "Folder..."), LOCTEXT("FolderTip", "Choose the folder that holds the packages"), [this] { PickFolder(); })]
			]
			+ SVerticalBox::Slot().AutoHeight().Padding(16, 24).HAlign(HAlign_Center)
			[
				SNew(SVerticalBox).Visibility_Lambda([this] { return All.Num() ? EVisibility::Collapsed : EVisibility::Visible; })
				+ SVerticalBox::Slot().AutoHeight().HAlign(HAlign_Center)[Note(LOCTEXT("NoFolder", "Where are your kami packages? Choose the folder that holds them, or download objects from the kami site."))]
				+ SVerticalBox::Slot().AutoHeight().HAlign(HAlign_Center).Padding(0, 12, 0, 4)
				[
					SNew(SButton).ButtonStyle(FAppStyle::Get(), "PrimaryButton").Text(LOCTEXT("ChooseFolder", "Choose the packages folder")).OnClicked_Lambda([this] { PickFolder(); return FReply::Handled(); })
				]
				+ SVerticalBox::Slot().AutoHeight().HAlign(HAlign_Center)
				[
					SNew(SButton).ButtonStyle(FAppStyle::Get(), "SimpleButton").Text(LOCTEXT("Site", "Open viewer.thekamiproject.org"))
					.OnClicked_Lambda([] { FPlatformProcess::LaunchURL(TEXT("https://viewer.thekamiproject.org"), nullptr, nullptr); return FReply::Handled(); })
				]
			]
			+ SVerticalBox::Slot().FillHeight(1.f).Padding(4, 0)
			[
				SAssignNew(Tiles, STileView<FItem>).ListItemsSource(&Shown).ItemWidth(124).ItemHeight(138).SelectionMode(ESelectionMode::Single)
				.OnMouseButtonDoubleClick_Lambda([this](FItem I) { AddItem(I); })
				.OnGenerateTile_Lambda([this](FItem I, const TSharedRef<STableViewBase>& Owner) -> TSharedRef<ITableRow> {
					AskPicture(I);
					return SNew(STableRow<FItem>, Owner).Style(FAppStyle::Get(), "ContentBrowser.AssetListView.ColumnListTableRow").Padding(4)
						.ToolTipText(FText::FromString(I->Name + TEXT("\n") + I->Category + TEXT("\n") + I->Id))
						[
							SNew(SVerticalBox)
							+ SVerticalBox::Slot().FillHeight(1.f)
							[
								SNew(SBorder).BorderImage(FAppStyle::GetBrush("Brushes.Recessed")).HAlign(HAlign_Center).VAlign(VAlign_Center).Padding(2)
								[
									SNew(SWidgetSwitcher).WidgetIndex_Lambda([I] { return I->Picture.IsValid() ? 1 : 0; })
									+ SWidgetSwitcher::Slot().HAlign(HAlign_Center).VAlign(VAlign_Center)
									[SNew(STextBlock).Text(FText::FromString(I->Name.Left(1).ToUpper())).Font(FCoreStyle::GetDefaultFontStyle("Bold", 26)).ColorAndOpacity(FSlateColor::UseSubduedForeground())]
									+ SWidgetSwitcher::Slot()
									[
										SNew(SBox).MaxDesiredWidth(112).MaxDesiredHeight(92)
										[SNew(SScaleBox).Stretch(EStretch::ScaleToFit)[SNew(SImage).Image_Lambda([I]() -> const FSlateBrush* { return I->Picture.Get(); })]]
									]
								]
							]
							+ SVerticalBox::Slot().AutoHeight().Padding(2, 3, 2, 0)
							[
								SNew(SBox).HeightOverride(28)
								[SNew(STextBlock).Text(FText::FromString(I->Name)).Font(FAppStyle::GetFontStyle("SmallFont")).AutoWrapText(true).Justification(ETextJustify::Center).OverflowPolicy(ETextOverflowPolicy::Ellipsis)]
							]
						];
				})
			]
			+ SVerticalBox::Slot().AutoHeight().Padding(8, 6)
			[
				SNew(SHorizontalBox)
				+ SHorizontalBox::Slot().FillWidth(1.f).VAlign(VAlign_Center)
				[SNew(STextBlock).ColorAndOpacity(FSlateColor::UseSubduedForeground()).Text_Lambda([this] { return FText::Format(LOCTEXT("Count", "{0} of {1} objects"), Shown.Num(), All.Num()); })]
				+ SHorizontalBox::Slot().AutoWidth()
				[
					SNew(SButton).ButtonStyle(FAppStyle::Get(), "PrimaryButton").Text(LOCTEXT("AddToLevel", "Add to the level")).ToolTipText(LOCTEXT("AddTip", "In front of the camera. A double click does the same"))
					.IsEnabled_Lambda([this] { return Tiles->GetNumItemsSelected() == 1; })
					.OnClicked_Lambda([this] { const TArray<FItem> Sel = Tiles->GetSelectedItems(); if (Sel.Num()) AddItem(Sel[0]); return FReply::Handled(); })
				]
			];
	}

	// ---- the flows
	TSharedRef<SWidget> FlowsPage()
	{
		return SNew(SVerticalBox)
			+ SVerticalBox::Slot().AutoHeight().Padding(8, 0, 8, 6)
			[
				SNew(SHorizontalBox)
				+ SHorizontalBox::Slot().FillWidth(1.f).VAlign(VAlign_Center)[Note(LOCTEXT("FlowsNote", "The missing objects of a flow join the level; the ones that are there stay in place. Everything starts again at t = 0."))]
				+ SHorizontalBox::Slot().AutoWidth().VAlign(VAlign_Center).Padding(4, 0, 0, 0)
				[
					Small(LOCTEXT("OpenArch", "Open..."), LOCTEXT("OpenArchTip", "Play a flow of your own (.arch)"), [this] {
						TArray<FString> Files;
						if (FDesktopPlatformModule::Get()->OpenFileDialog(FSlateApplication::Get().FindBestParentWindowHandleForDialogs(AsShared()), TEXT("A flow"), FString(), FString(),
								TEXT("Flow (*.arch)|*.arch"), EFileDialogFlags::None, Files) && Files.Num()) { Play(Files[0]); Show(0); }
					})
				]
			]
			+ SVerticalBox::Slot().FillHeight(1.f)
			[
				SAssignNew(FlowList, SListView<FFlowItem>).ListItemsSource(&Flows).SelectionMode(ESelectionMode::None)
				.OnGenerateRow_Lambda([this](FFlowItem F, const TSharedRef<STableViewBase>& Owner) -> TSharedRef<ITableRow> {
					const bool bReady = F->Missing.Num() == 0;
					return SNew(STableRow<FFlowItem>, Owner).Padding(FMargin(8, 5))
						[
							SNew(SHorizontalBox)
							+ SHorizontalBox::Slot().FillWidth(1.f)
							[
								SNew(SVerticalBox)
								+ SVerticalBox::Slot().AutoHeight()[SNew(STextBlock).Text(FText::FromString(F->Title)).Font(FAppStyle::GetFontStyle("BoldFont")).AutoWrapText(true)]
								+ SVerticalBox::Slot().AutoHeight()[Note(FText::FromString(bReady ? F->Description : TEXT("Needs ") + FString::Join(F->Missing, TEXT(", "))))]
							]
							+ SHorizontalBox::Slot().AutoWidth().VAlign(VAlign_Center).Padding(8, 0, 0, 0)
							[
								SNew(SButton).ButtonStyle(FAppStyle::Get(), "PrimaryButton").Text(LOCTEXT("PlayFlow", "Play")).IsEnabled(bReady)
								.OnClicked_Lambda([this, F] { Play(F->File); Show(0); return FReply::Handled(); })
							]
						];
				})
			];
	}

	int32 Page = 0;
	TSharedPtr<SSegmentedControl<int32>> Pages;
	TSharedPtr<SWidgetSwitcher> Switcher;
	TSharedPtr<SBox> ObjectBox;
	TSharedPtr<SSearchBox> SearchBox;
	TSharedPtr<STileView<FItem>> Tiles;
	TSharedPtr<SListView<FFlowItem>> FlowList;
	TArray<FItem> All, Shown;
	TArray<FFlowItem> Flows;
	FString Folder, Query, Shape, Dragged;
	double DragValue = 0.0, LastT = -1.0;
	FObject Card, State, Values, States, Flow;
	TSet<FString> Driven;
	TMap<FString, bool> Closed;
	bool bTouch = false;
	TWeakObjectPtr<AKamiTwinActor> LastActor;
	TWeakObjectPtr<USceneComponent> LastPart;
};

TWeakPtr<SKamiPanel> SKamiPanel::Now;

// --------------------------------------------------------------------------------------------------------- the editor
UKamiTwinSubsystem* KamiPanel::Twins()
{
	if (!GEditor) return nullptr;
	UWorld* World = GEditor->PlayWorld ? GEditor->PlayWorld.Get() : GEditor->GetEditorWorldContext().World();
	return World ? World->GetSubsystem<UKamiTwinSubsystem>() : nullptr;
}

AKamiTwinActor* KamiPanel::Add(const FString& File)
{
	UKamiTwinSubsystem* S = Twins();
	if (!S) return nullptr;
	const FString Id = FPaths::GetBaseFilename(File);
	AKamiTwinActor* Actor = S->ActorOf(Id);
	if (!Actor)
	{
		FScopedSlowTask Slow(1.f, FText::Format(LOCTEXT("Opening", "Opening {0}..."), FText::FromString(Id)));
		Slow.MakeDialog();
		FVector Location = FVector::ZeroVector;
		float Yaw = 0.f;
		const FLevelEditorViewportClient* View = GCurrentLevelEditingViewportClient;
		if (View)
		{
			Location = View->GetViewLocation() + View->GetViewRotation().Vector() * 150.0;
			Yaw = View->GetViewRotation().Yaw + 90.f;   // it faces the camera: its front is +y in Unreal
		}
		FString Error;
		Slow.EnterProgressFrame(1.f);
		Actor = S->SpawnTwin(File, Location, Yaw, Error);
		if (!Actor)
		{
			Tell(Error);
			return nullptr;
		}
		Frame({Actor});
	}
	if (!GEditor->PlayWorld)
	{
		GEditor->SelectNone(false, true);
		GEditor->SelectActor(Actor, true, true);
	}
	return Actor;
}

static TSharedRef<SDockTab> MakeTab()
{
	const TSharedRef<SDockTab> T = SNew(SDockTab).TabRole(ETabRole::NomadTab).Label(LOCTEXT("TabTitle", "Kami"))[SNew(SKamiPanel)];
	T->SetTabIcon(FSlateIcon(TEXT("KamiTwinsStyle"), "Kami.Icon.Small").GetIcon());
	GTab = T;
	return T;
}

void KamiPanel::Open()
{
	if (const TSharedPtr<SDockTab> T = GTab.Pin())
	{
		T->ActivateInParent(ETabActivationCause::SetDirectly);
		T->DrawAttention();
		return;
	}
	// Beside the Details, where there is room for it; a layout with no Details gets it in a window of its own.
	const FName Details(TEXT("LevelEditorSelectionDetails"));
	const FLevelEditorModule& Level = FModuleManager::LoadModuleChecked<FLevelEditorModule>(TEXT("LevelEditor"));
	const TSharedPtr<FTabManager> Tabs = Level.GetLevelEditorTabManager();
	if (Tabs.IsValid() && Tabs->FindExistingLiveTab(FTabId(Details)).IsValid())
		Tabs->InsertNewDocumentTab(Tab, Tab, FTabManager::FLiveTabSearch(Details), MakeTab());
	else FGlobalTabmanager::Get()->TryInvokeTab(Tab);
}

void KamiPanel::Register(const FSimpleDelegate& OpenConsole)
{
	GOpenConsole = OpenConsole;
	GProblem = AKamiTwinActor::Problem.AddLambda([](const FString& What) { Tell(What); });
	const TSharedPtr<IPlugin> Plugin = IPluginManager::Get().FindPlugin(TEXT("KamiTwins"));
	GStyle = MakeShared<FSlateStyleSet>(TEXT("KamiTwinsStyle"));
	if (Plugin.IsValid())
	{
		GStyle->SetContentRoot(Plugin->GetBaseDir() / TEXT("Resources"));
		GStyle->Set("Kami.Icon", new FSlateVectorImageBrush(GStyle->RootToContentDir(TEXT("KamiIcon.svg")), FVector2D(20, 20)));
		GStyle->Set("Kami.Icon.Small", new FSlateVectorImageBrush(GStyle->RootToContentDir(TEXT("KamiIcon.svg")), FVector2D(16, 16)));
	}
	FSlateStyleRegistry::RegisterSlateStyle(*GStyle);
	FModuleManager::LoadModuleChecked<IModuleInterface>(TEXT("ImageWrapper"));   // the library's pictures are read off the game thread

	FGlobalTabmanager::Get()->RegisterNomadTabSpawner(Tab, FOnSpawnTab::CreateLambda([](const FSpawnTabArgs&) { return MakeTab(); }))
		.SetDisplayName(LOCTEXT("TabTitle", "Kami"))
		.SetTooltipText(LOCTEXT("TabTip", "The kamis of this level, the library and the flows"))
		.SetIcon(FSlateIcon(TEXT("KamiTwinsStyle"), "Kami.Icon.Small"))
		.SetMenuType(ETabSpawnerMenuType::Hidden);
	FLevelEditorModule& Level = FModuleManager::LoadModuleChecked<FLevelEditorModule>(TEXT("LevelEditor"));
	GLayout = Level.OnRegisterLayoutExtensions().AddLambda([](FLayoutExtender& Extender) {
		Extender.ExtendLayout(FTabId(TEXT("LevelEditorSelectionDetails")), ELayoutExtensionPosition::Before, FTabManager::FTab(Tab, ETabState::ClosedTab));
	});
}

void KamiPanel::Unregister()
{
	AKamiTwinActor::Problem.Remove(GProblem);
	if (FLevelEditorModule* Level = FModuleManager::GetModulePtr<FLevelEditorModule>(TEXT("LevelEditor"))) Level->OnRegisterLayoutExtensions().Remove(GLayout);
	if (FSlateApplication::IsInitialized()) FGlobalTabmanager::Get()->UnregisterNomadTabSpawner(Tab);
	if (GStyle.IsValid()) FSlateStyleRegistry::UnRegisterSlateStyle(*GStyle);
	GStyle.Reset();
	GOpenConsole.Unbind();
}

FString KamiPanel::Drive(const FString& ArgumentsJson, FString& Error)
{
	const FObject A = Parse(ArgumentsJson);
	if (!SKamiPanel::Now.IsValid()) Open();
	const TSharedPtr<SKamiPanel> P = SKamiPanel::Now.Pin();
	UKamiTwinSubsystem* S = Twins();
	if (!P.IsValid() || !S) { Error = TEXT("the Kami panel could not be opened"); return FString(); }
	if (const FString Search = Str(A, TEXT("search")); !Search.IsEmpty()) P->Search(Search);
	if (const FString Which = Str(A, TEXT("add")); !Which.IsEmpty() && !Add(UKamiTwinSubsystem::PackageFile(Which))) { Error = TEXT("could not add ") + Which; return FString(); }
	if (const FString Which = Str(A, TEXT("object")); !Which.IsEmpty()) P->Choose(Which);
	if (const FString Which = Str(A, TEXT("flow")); !Which.IsEmpty())
	{
		Error = P->Play(FPaths::FileExists(Which) ? Which : FlowsDir() / Which + TEXT(".arch"));
		if (!Error.IsEmpty()) return FString();
	}
	FString Control;
	if (const FString Which = Str(A, TEXT("part")); !Which.IsEmpty())
	{
		// what a click on that part of the object does
		AKamiTwinActor* Actor = S->ActorOf(P->Id);
		USceneComponent* C = Actor ? Actor->ComponentOf(Which) : nullptr;
		if (!C) { Error = TEXT("no part ") + Which; return FString(); }
		FString Of;
		Control = S->ControlOf(C, Of);
		P->Part = Control;
	}
	bool bFrame = false;
	if (A->TryGetBoolField(TEXT("frame"), bFrame) && bFrame) Frame({S->ActorOf(P->Id)});
	if (const FString Script = Str(A, TEXT("act")); !Script.IsEmpty()) P->Act(Script);
	const FString Page = Str(A, TEXT("page"));
	if (!Page.IsEmpty()) P->Show(Page == TEXT("library") ? 1 : Page == TEXT("flows") ? 2 : 0);
	FString Now;
	if (S->ActorOf(P->Id)) S->Call(TEXT("panel"), Text(Args({{TEXT("object"), P->Id}})), Now);
	return FString::Printf(TEXT("%s | library: %d shown | part works: %s | %s"), *P->Id, P->Count(), Control.IsEmpty() ? TEXT("-") : *Control, *Now);
}

#undef LOCTEXT_NAMESPACE
