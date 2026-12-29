// Copyright (c) 2026 jesus luque.
#include "KamiFlowCommandlet.h"
#include "KamiCore.h"
#include "KamiTwinLog.h"
#include "KamiTwinModule.h"
#include "HAL/FileManager.h"
#include "Misc/FileHelper.h"
#include "Misc/Paths.h"

#include UE_INLINE_GENERATED_CPP_BY_NAME(KamiFlowCommandlet)

int32 UKamiFlowCommandlet::Main(const FString& Params)
{
	FString Packages, Flows, Out;
	FParse::Value(*Params, TEXT("packages="), Packages);
	FParse::Value(*Params, TEXT("flows="), Flows);
	FParse::Value(*Params, TEXT("out="), Out);
	if (Packages.IsEmpty() || Flows.IsEmpty() || Out.IsEmpty())
	{
		UE_LOG(LogKamiTwin, Error, TEXT("KamiFlow: -packages=<dir> -flows=<dir or .arch> -out=<dir>"));
		return 2;
	}
	TArray<FString> Files;
	if (Flows.EndsWith(TEXT(".arch"))) Files.Add(Flows);
	else
	{
		IFileManager::Get().FindFiles(Files, *(Flows / TEXT("*.arch")), true, false);
		for (FString& F : Files) F = Flows / F;
		Files.Sort();
	}
	IFileManager::Get().MakeDirectory(*Out, true);
	kami::Player Player;
	Player.scriptDir = std::string(TCHAR_TO_UTF8(*FKamiTwinModule::ScriptDir()));
	int32 Ok = 0;
	for (const FString& File : Files)
	{
		FString Text;
		FFileHelper::LoadFileToString(Text, *File);
		const FString Name = FPaths::GetBaseFilename(File).Replace(TEXT("-"), TEXT("_"));
		auto Scene = kami::flowScene(Player, std::string(TCHAR_TO_UTF8(*Text)), std::string(TCHAR_TO_UTF8(*FPaths::GetCleanFilename(File))),
			std::string(TCHAR_TO_UTF8(*Packages)));
		if (!Scene)
		{
			UE_LOG(LogKamiTwin, Warning, TEXT("KamiFlow: %s: %s"), *Name, UTF8_TO_TCHAR(Scene.error.c_str()));
			continue;
		}
		FFileHelper::SaveStringToFile(FString(UTF8_TO_TCHAR(Scene.value.c_str())), *(Out / Name + TEXT(".json")), FFileHelper::EEncodingOptions::ForceUTF8WithoutBOM);
		UE_LOG(LogKamiTwin, Display, TEXT("KamiFlow: %s"), *Name);
		++Ok;
	}
	UE_LOG(LogKamiTwin, Display, TEXT("KamiFlow: %d/%d flows as scenes"), Ok, Files.Num());
	return Ok == Files.Num() ? 0 : 1;
}
