// Copyright (c) 2026 jesus luque.
// The editor's way in: Tools > Kami > "Add kami twin..." (a package's <id>.usda, placed in front of the camera) and
// "Kami console", a tab that runs kami scene lines on the twins of the editor (or PIE) world:
//   ph5: switch on, +2 wait          (kami's script, run_script)
//   ph5.get_state {}                 (one of the twin's MCP tools, JSON arguments)
//   wait 3                           (advance the clock)
#include "DesktopPlatformModule.h"
#include "Editor.h"
#include "Framework/Application/SlateApplication.h"
#include "Framework/Docking/TabManager.h"
#include "IDesktopPlatform.h"
#include "KamiTwinActor.h"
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

UWorld* TwinWorld()
{
	if (!GEditor) return nullptr;
	if (GEditor->PlayWorld) return GEditor->PlayWorld;
	return GEditor->GetEditorWorldContext().World();
}

UKamiTwinSubsystem* Twins()
{
	UWorld* World = TwinWorld();
	return World ? World->GetSubsystem<UKamiTwinSubsystem>() : nullptr;
}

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
	FVector Location = FVector::ZeroVector;
	float Yaw = 0.f;
	if (GCurrentLevelEditingViewportClient)
	{
		const FVector Eye = GCurrentLevelEditingViewportClient->GetViewLocation();
		const FRotator View = GCurrentLevelEditingViewportClient->GetViewRotation();
		Location = Eye + View.Vector() * 150.0;
		// The twin faces the camera: its front (+y in Unreal) towards the eye.
		Yaw = View.Yaw + 90.f;
	}
	FString Error;
	AKamiTwinActor* Actor = S->SpawnTwin(Files[0], Location, Yaw, Error);
	if (!Actor)
	{
		UE_LOG(LogTemp, Error, TEXT("kami: %s"), *Error);
		return;
	}
	GEditor->SelectNone(true, true);
	GEditor->SelectActor(Actor, true, true);
}

class SKamiConsole : public SCompoundWidget
{
public:
	SLATE_BEGIN_ARGS(SKamiConsole) {}
	SLATE_END_ARGS()

	void Construct(const FArguments&)
	{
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

private:
	void Run()
	{
		UKamiTwinSubsystem* S = Twins();
		const FString Text = Line->GetText().ToString().TrimStartAndEnd();
		if (!S || Text.IsEmpty()) return;
		const TArray<FString> Ids = S->TwinIds();
		FString Result;
		const bool bOk = S->SceneLine(Ids.Num() ? Ids[0] : FString(), Text, 0.0, Result);
		Log = FString::Printf(TEXT("> %s\n%s%s\n\n"), *Text, bOk ? TEXT("") : TEXT("error: "), *Result) + Log;
		Output->SetText(FText::FromString(Log.Left(64 * 1024)));
	}

	TSharedPtr<SEditableTextBox> Line;
	TSharedPtr<SMultiLineEditableTextBox> Output;
	FString Log;
};
}

class FKamiTwinEditorModule : public IModuleInterface
{
public:
	virtual void StartupModule() override
	{
		FGlobalTabmanager::Get()->RegisterNomadTabSpawner(ConsoleTab, FOnSpawnTab::CreateLambda([](const FSpawnTabArgs&) {
			return SNew(SDockTab).TabRole(ETabRole::NomadTab)[SNew(SKamiConsole)];
		}))
			.SetDisplayName(LOCTEXT("ConsoleTitle", "Kami console"))
			.SetMenuType(ETabSpawnerMenuType::Hidden);
		UToolMenus::RegisterStartupCallback(FSimpleMulticastDelegate::FDelegate::CreateRaw(this, &FKamiTwinEditorModule::Menus));
	}

	virtual void ShutdownModule() override
	{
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
		Section.AddMenuEntry(TEXT("KamiAddTwin"), LOCTEXT("AddTwin", "Add kami twin..."),
			LOCTEXT("AddTwinTip", "Place a flexo twin package (<id>.usda) in front of the camera."), FSlateIcon(),
			FUIAction(FExecuteAction::CreateStatic(&AddTwin)));
		Section.AddMenuEntry(TEXT("KamiConsole"), LOCTEXT("Console", "Kami console"),
			LOCTEXT("ConsoleTip", "Run kami scene lines (scripts, tools, waits) on the twins of this world."), FSlateIcon(),
			FUIAction(FExecuteAction::CreateLambda([] { FGlobalTabmanager::Get()->TryInvokeTab(ConsoleTab); })));
	}
};

IMPLEMENT_MODULE(FKamiTwinEditorModule, KamiTwinEditor)

#undef LOCTEXT_NAMESPACE
