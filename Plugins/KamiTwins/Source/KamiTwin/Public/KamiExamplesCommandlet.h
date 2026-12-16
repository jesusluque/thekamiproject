// Copyright (c) 2026 jesus luque.
#pragma once
#include "Commandlets/Commandlet.h"
#include "KamiExamplesCommandlet.generated.h"

/**
 * Every twin's own examples (twin:examples), as kami web's bin/kami-examples.mjs and flexo's twin_doc run them: each
 * from a fresh start, its script, then its states against the expected values (tol 1e-6 + 1e-3|e|, or its own).
 *   UnrealEditor-Cmd <project> -run=KamiExamples -packages=<flexo>/package [-ids=a,b] [-out=results.json]
 */
UCLASS()
class UKamiExamplesCommandlet : public UCommandlet
{
	GENERATED_BODY()
public:
	UKamiExamplesCommandlet();
	virtual int32 Main(const FString& Params) override;
};
