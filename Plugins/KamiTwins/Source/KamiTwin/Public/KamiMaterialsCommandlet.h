// Copyright (c) 2026 jesus luque.
#pragma once
#include "Commandlets/Commandlet.h"
#include "KamiMaterialsCommandlet.generated.h"

/** Writes the plugin's surfaces, Content/M_KamiTwin(_Translucent).uasset, with this engine:
 *  UnrealEditor-Cmd <project> -run=KamiMaterials */
UCLASS()
class UKamiMaterialsCommandlet : public UCommandlet
{
	GENERATED_BODY()
public:
	UKamiMaterialsCommandlet() { IsClient = false; IsServer = false; IsEditor = true; LogToConsole = true; }
	virtual int32 Main(const FString& Params) override;
};
