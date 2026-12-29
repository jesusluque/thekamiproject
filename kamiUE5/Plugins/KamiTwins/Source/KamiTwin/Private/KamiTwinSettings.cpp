// Copyright (c) 2026 jesus luque.
#include "KamiTwinSettings.h"
#include "HAL/PlatformMisc.h"

#include UE_INLINE_GENERATED_CPP_BY_NAME(KamiTwinSettings)

UKamiTwinSettings::UKamiTwinSettings()
{
	CategoryName = TEXT("Plugins");
	SectionName = TEXT("Kami Twins");
}

FString UKamiTwinSettings::Packages() const
{
	const FString Env = FPlatformMisc::GetEnvironmentVariable(TEXT("KAMI_PACKAGES"));
	return Env.IsEmpty() ? PackagesDir.Path : Env;
}

int32 UKamiTwinSettings::Port() const
{
	const FString Env = FPlatformMisc::GetEnvironmentVariable(TEXT("KAMI_MCP_PORT"));
	return Env.IsEmpty() ? McpPort : FCString::Atoi(*Env);
}
