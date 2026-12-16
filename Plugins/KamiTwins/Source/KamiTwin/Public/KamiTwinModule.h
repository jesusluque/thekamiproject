// Copyright (c) 2026 jesus luque.
#pragma once
#include "Modules/ModuleInterface.h"
#include "Containers/UnrealString.h"

class KAMITWIN_API FKamiTwinModule : public IModuleInterface
{
public:
	virtual void StartupModule() override;
	virtual void ShutdownModule() override;
	/// Resources/js of this plugin: flexo's runtime, kami's World and Session, the door.
	static FString ScriptDir();
};
