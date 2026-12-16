// Copyright (c) 2026 jesus luque.
#include "KamiTwinModule.h"
#include "KamiTwinLog.h"
#include "Interfaces/IPluginManager.h"
#include "Misc/Paths.h"
#include "Modules/ModuleManager.h"
#include "KamiMcpServer.h"
#include "KamiTwinSettings.h"
#include "Misc/CoreDelegates.h"

DEFINE_LOG_CATEGORY(LogKamiTwin);

FString FKamiTwinModule::ScriptDir()
{
	const TSharedPtr<IPlugin> Plugin = IPluginManager::Get().FindPlugin(TEXT("KamiTwins"));
	const FString Base = Plugin.IsValid() ? Plugin->GetBaseDir() : FPaths::ProjectPluginsDir() / TEXT("KamiTwins");
	return FPaths::ConvertRelativePathToFull(Base / TEXT("Resources") / TEXT("js"));
}

void FKamiTwinModule::StartupModule()
{
	// The MCP server in an editor or a game, not in a commandlet or a cook.
	PRAGMA_DISABLE_DEPRECATION_WARNINGS  // GetOnPostEngineInit() is newer than 5.3
	FCoreDelegates::OnPostEngineInit.AddLambda([]() {
		if (IsRunningCommandlet() || !GetDefault<UKamiTwinSettings>()->bServeMcp) return;
		FKamiMcpServer::Start(GetDefault<UKamiTwinSettings>()->Port());
	});
	PRAGMA_ENABLE_DEPRECATION_WARNINGS
}

void FKamiTwinModule::ShutdownModule()
{
	FKamiMcpServer::Stop();
}

IMPLEMENT_MODULE(FKamiTwinModule, KamiTwin)
