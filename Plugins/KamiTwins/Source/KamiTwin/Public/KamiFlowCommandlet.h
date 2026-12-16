// Copyright (c) 2026 jesus luque.
#pragma once
#include "Commandlets/Commandlet.h"
#include "KamiFlowCommandlet.generated.h"

/** Archetype flows (.arch) as kami scenes, as kami web's bin/kami-arch-scene.mjs writes them:
 *  UnrealEditor-Cmd <project> -run=KamiFlow -packages=<dir> -flows=<dir or .arch> -out=<dir>   -> <out>/<name>.json */
UCLASS()
class UKamiFlowCommandlet : public UCommandlet
{
	GENERATED_BODY()
public:
	UKamiFlowCommandlet() { IsClient = false; IsServer = false; IsEditor = true; LogToConsole = true; }
	virtual int32 Main(const FString& Params) override;
};
