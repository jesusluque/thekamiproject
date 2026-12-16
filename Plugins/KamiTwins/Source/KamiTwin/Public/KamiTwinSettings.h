// Copyright (c) 2026 jesus luque.
#pragma once
#include "CoreMinimal.h"
#include "Engine/DeveloperSettings.h"
#include "Engine/EngineTypes.h"
#include "KamiTwinSettings.generated.h"

/** Project Settings > Plugins > Kami Twins. */
UCLASS(Config = EditorPerProjectUserSettings, meta = (DisplayName = "Kami Twins"))
class KAMITWIN_API UKamiTwinSettings : public UDeveloperSettings
{
	GENERATED_BODY()
public:
	UKamiTwinSettings();
	virtual FName GetCategoryName() const override { return TEXT("Plugins"); }

	/** flexo's package folder: <this>/<id>/<id>.usda. KAMI_PACKAGES overrides it. */
	UPROPERTY(Config, EditAnywhere, Category = "Packages")
	FDirectoryPath PackagesDir;

	/** Serve the MCP tools (streamable HTTP, POST http://127.0.0.1:<port>/mcp) while the editor runs. */
	UPROPERTY(Config, EditAnywhere, Category = "MCP")
	bool bServeMcp = true;

	/** KAMI_MCP_PORT overrides it. */
	UPROPERTY(Config, EditAnywhere, Category = "MCP", meta = (ClampMin = "1024", ClampMax = "65535"))
	int32 McpPort = 8792;

	FString Packages() const;
	int32 Port() const;
};
