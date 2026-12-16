// Copyright (c) 2026 jesus luque.
#include "KamiTwinModule.h"
#include "KamiTwinLog.h"
#include "Interfaces/IPluginManager.h"
#include "Misc/Paths.h"
#include "Modules/ModuleManager.h"

DEFINE_LOG_CATEGORY(LogKamiTwin);

FString FKamiTwinModule::ScriptDir()
{
	const TSharedPtr<IPlugin> Plugin = IPluginManager::Get().FindPlugin(TEXT("KamiTwins"));
	const FString Base = Plugin.IsValid() ? Plugin->GetBaseDir() : FPaths::ProjectPluginsDir() / TEXT("KamiTwins");
	return FPaths::ConvertRelativePathToFull(Base / TEXT("Resources") / TEXT("js"));
}

IMPLEMENT_MODULE(FKamiTwinModule, KamiTwin)
