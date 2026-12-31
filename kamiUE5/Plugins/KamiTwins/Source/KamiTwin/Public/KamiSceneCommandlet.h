// Copyright (c) 2026 jesus luque.
#pragma once
#include "Commandlets/Commandlet.h"
#include "KamiSceneCommandlet.generated.h"

/**
 * Scenes (the format kami web and the flow engine share) run headless, and each object's final states compared with kami
 * web's result beside the scene (<name>.kami.json), tol 1e-6 + 1e-3|e|.
 *   UnrealEditor-Cmd <project> -run=KamiScene -packages=<flexo>/package -scenes=<folder or file.json> [-out=results.json]
 */
UCLASS()
class UKamiSceneCommandlet : public UCommandlet
{
	GENERATED_BODY()
public:
	UKamiSceneCommandlet();
	virtual int32 Main(const FString& Params) override;
};
