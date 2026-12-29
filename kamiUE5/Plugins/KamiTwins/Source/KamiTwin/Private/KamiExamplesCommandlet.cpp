// Copyright (c) 2026 jesus luque.
#include "KamiExamplesCommandlet.h"
#include "KamiCore.h"
#include "KamiTwinLog.h"
#include "KamiTwinModule.h"
#include "HAL/FileManager.h"
#include "HAL/PlatformTime.h"
#include "Misc/FileHelper.h"
#include "Misc/Paths.h"

#include "nlohmann/json.hpp"

#include UE_INLINE_GENERATED_CPP_BY_NAME(KamiExamplesCommandlet)

UKamiExamplesCommandlet::UKamiExamplesCommandlet()
{
	IsClient = false;
	IsServer = false;
	IsEditor = true;   // 5.8: editor plugins (StateTree) assert on GEditor otherwise
	LogToConsole = true;
}

int32 UKamiExamplesCommandlet::Main(const FString& Params)
{
	FString Packages, Ids, Out;
	FParse::Value(*Params, TEXT("packages="), Packages);
	FParse::Value(*Params, TEXT("ids="), Ids, false);  // a,b,c: do not stop at the commas
	FParse::Value(*Params, TEXT("out="), Out);
	if (Packages.IsEmpty())
	{
		UE_LOG(LogKamiTwin, Error, TEXT("KamiExamples: -packages=<folder of package/<id>/<id>.usda> is required"));
		return 2;
	}
	TArray<FString> List;
	if (!Ids.IsEmpty())
	{
		Ids.ParseIntoArray(List, TEXT(","));
	}
	else
	{
		IFileManager::Get().FindFiles(List, *(Packages / TEXT("*")), false, true);
		List.Sort();
	}
	nlohmann::json Report = nlohmann::json::array();
	int32 Total = 0, Passed = 0, Twins = 0, Broken = 0;
	for (const FString& Id : List)
	{
		const FString File = Packages / Id / (Id + TEXT(".usda"));
		if (!FPaths::FileExists(File)) continue;
		const double Start = FPlatformTime::Seconds();
		kami::Player Player;
		Player.scriptDir = TCHAR_TO_UTF8(*FKamiTwinModule::ScriptDir());
		nlohmann::json Entry = {{"id", TCHAR_TO_UTF8(*Id)}};
		const kami::Result<std::string> Opened = Player.open(TCHAR_TO_UTF8(*File));
		if (!Opened)
		{
			Entry["error"] = Opened.error;
			++Broken;
			UE_LOG(LogKamiTwin, Warning, TEXT("%s: %s"), *Id, UTF8_TO_TCHAR(Opened.error.c_str()));
			Report.push_back(Entry);
			continue;
		}
		++Twins;
		const kami::Result<std::string> Checked = Player.call("check_examples", "{}");
		int32 Ok = 0, Count = 0;
		if (!Checked)
		{
			Entry["error"] = Checked.error;
			++Broken;
		}
		else
		{
			const nlohmann::json Results = nlohmann::json::parse(Checked.value, nullptr, false);
			nlohmann::json Fails = nlohmann::json::array();
			for (const nlohmann::json& R : Results)
			{
				++Count;
				if (R["fails"].empty()) ++Ok;
				else Fails.push_back(R);
			}
			Entry["examples"] = Count;
			Entry["passed"] = Ok;
			if (!Fails.empty()) Entry["fails"] = Fails;
		}
		Entry["seconds"] = FPlatformTime::Seconds() - Start;
		Total += Count;
		Passed += Ok;
		UE_LOG(LogKamiTwin, Display, TEXT("%-28s %d/%d  %.1f s%s"), *Id, Ok, Count, FPlatformTime::Seconds() - Start,
			Checked ? TEXT("") : *FString(UTF8_TO_TCHAR(Checked.error.c_str())));
		Report.push_back(Entry);
	}
	UE_LOG(LogKamiTwin, Display, TEXT("KamiExamples: %d/%d examples passed over %d twins (%d could not run)"), Passed, Total, Twins, Broken);
	if (!Out.IsEmpty())
	{
		const nlohmann::json Doc = {{"passed", Passed}, {"examples", Total}, {"twins", Twins}, {"broken", Broken}, {"results", Report}};
		FFileHelper::SaveStringToFile(UTF8_TO_TCHAR(Doc.dump(1, ' ', false, nlohmann::json::error_handler_t::replace).c_str()), *Out, FFileHelper::EEncodingOptions::ForceUTF8WithoutBOM);
	}
	return Passed == Total && Broken == 0 ? 0 : 1;
}
