// Copyright (c) 2026 jesus luque.
#include "KamiMaterialsCommandlet.h"
#include "KamiMaterials.h"
#include "KamiTwinLog.h"

#include UE_INLINE_GENERATED_CPP_BY_NAME(KamiMaterialsCommandlet)

int32 UKamiMaterialsCommandlet::Main(const FString& Params)
{
#if WITH_EDITOR
	FString Report;
	const bool bOk = KamiMaterials::SaveAssets(Report);
	UE_LOG(LogKamiTwin, Display, TEXT("KamiMaterials: %s"), *Report);
	return bOk ? 0 : 1;
#else
	return 1;
#endif
}
