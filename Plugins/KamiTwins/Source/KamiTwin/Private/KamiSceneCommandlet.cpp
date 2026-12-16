// Copyright (c) 2026 jesus luque.
#include "KamiSceneCommandlet.h"
#include "KamiCore.h"
#include "KamiTwinLog.h"
#include "KamiTwinModule.h"
#include "HAL/FileManager.h"
#include "Misc/FileHelper.h"
#include "Misc/Paths.h"

#include "nlohmann/json.hpp"

#include <cmath>

#include UE_INLINE_GENERATED_CPP_BY_NAME(KamiSceneCommandlet)

namespace
{
	std::string Utf8(const FString& S) { return std::string(TCHAR_TO_UTF8(*S)); }

	nlohmann::json ReadJson(const FString& File)
	{
		FString Text;
		if (!FFileHelper::LoadFileToString(Text, *File)) return nlohmann::json();
		return nlohmann::json::parse(Utf8(Text), nullptr, false);
	}

	bool Close(double A, double E) { return std::isnan(E) ? std::isnan(A) : std::fabs(A - E) <= 1e-6 + 1e-3 * std::fabs(E); }

	double Num(const nlohmann::json& V)
	{
		const nlohmann::json& X = V.is_object() && V.contains("value") ? V["value"] : V;
		if (X.is_number()) return X.get<double>();
		if (X.is_boolean()) return X.get<bool>() ? 1.0 : 0.0;
		return std::nan("");
	}
}

UKamiSceneCommandlet::UKamiSceneCommandlet()
{
	IsClient = false;
	IsServer = false;
	IsEditor = true;
	LogToConsole = true;
}

int32 UKamiSceneCommandlet::Main(const FString& Params)
{
	FString Packages, Scenes, Out;
	FParse::Value(*Params, TEXT("packages="), Packages);
	FParse::Value(*Params, TEXT("scenes="), Scenes);
	FParse::Value(*Params, TEXT("out="), Out);
	TArray<FString> Files;
	if (Scenes.EndsWith(TEXT(".json")))
	{
		Files.Add(Scenes);
	}
	else
	{
		IFileManager::Get().FindFiles(Files, *(Scenes / TEXT("*.json")), true, false);
		Files = Files.FilterByPredicate([](const FString& F) { return !F.EndsWith(TEXT(".kami.json")); });
		for (FString& F : Files) F = Scenes / F;
		Files.Sort();
	}
	nlohmann::json Report = nlohmann::json::array();
	int32 Same = 0, Run = 0;
	for (const FString& File : Files)
	{
		const nlohmann::json Scene = ReadJson(File);
		const FString Name = FPaths::GetBaseFilename(File);
		nlohmann::json Entry = {{"scene", Utf8(Name)}};
		if (!Scene.is_object())
		{
			Entry["error"] = "not JSON";
			Report.push_back(Entry);
			continue;
		}
		kami::Player Player;
		Player.scriptDir = Utf8(FKamiTwinModule::ScriptDir());
		nlohmann::json Steps = nlohmann::json::array();
		bool Ok = true;
		std::string First;
		for (const nlohmann::json& O : Scene.value("objects", nlohmann::json::array()))
		{
			const std::string Id = O.value("package", std::string());
			if (First.empty()) First = Id;
			const FString Usda = Packages / UTF8_TO_TCHAR(Id.c_str()) / (FString(UTF8_TO_TCHAR(Id.c_str())) + TEXT(".usda"));
			const kami::Result<std::string> R = Player.open(Utf8(Usda));
			if (!R) { Ok = false; Steps.push_back({{"step", "open " + Id}, {"ok", false}, {"error", R.error}}); }
		}
		if (Ok)
		{
			Player.call("tool", nlohmann::json{{"name", "reset"}, {"arguments", nlohmann::json::object()}}.dump());
			for (const nlohmann::json& O : Scene.value("objects", nlohmann::json::array()))
			{
				if (O.contains("variant") && O["variant"].is_string())
				{
					const auto R = Player.call("tool", nlohmann::json{{"object", O["package"]}, {"name", "set_variant"}, {"arguments", {{"name", O["variant"]}}}}.dump());
					Steps.push_back({{"step", "variant " + O["variant"].get<std::string>()}, {"ok", R.ok}});
				}
			}
			for (const nlohmann::json& L : Scene.value("links", nlohmann::json::array()))
			{
				const std::string Link = L.get<std::string>();
				const size_t Arrow = Link.find("->");
				auto Trim = [](std::string S) { S.erase(0, S.find_first_not_of(" \t")); S.erase(S.find_last_not_of(" \t") + 1); return S; };
				const std::string From = Trim(Link.substr(0, Arrow)), To = Trim(Link.substr(Arrow + 2));
				const auto R = Player.call("twin_connect", nlohmann::json{{"from", From}, {"to", To}}.dump());
				Steps.push_back({{"step", "link " + Link}, {"ok", R.ok}});
				if (!R) Steps.back()["error"] = R.error;
			}
			const double Settle = Scene.contains("settle") && Scene["settle"].is_number() ? Scene["settle"].get<double>() : -1.0;
			for (const nlohmann::json& L : Scene.value("script", nlohmann::json::array()))
			{
				const std::string Line = L.get<std::string>();
				const auto R = kami::sceneLine(Player, First, Line, Settle);
				Steps.push_back({{"step", Line}, {"ok", R.ok}});
				if (!R) Steps.back()["error"] = R.error;
			}
		}
		// Final states against kami web's.
		const nlohmann::json Reference = ReadJson(FPaths::GetPath(File) / Name + TEXT(".kami.json"));
		nlohmann::json Objects = nlohmann::json::object(), Diffs = nlohmann::json::array();
		int32 Compared = 0;
		for (const nlohmann::json& O : Scene.value("objects", nlohmann::json::array()))
		{
			const std::string Id = O.value("package", std::string());
			const auto G = Player.call("tool", nlohmann::json{{"object", Id}, {"name", "get_state"}, {"arguments", nlohmann::json::object()}}.dump());
			if (!G) continue;
			const nlohmann::json State = nlohmann::json::parse(G.value, nullptr, false);
			const nlohmann::json Mine = State.contains("states") ? State["states"] : State.value("state", nlohmann::json::object());
			Objects[Id] = {{"t", State.value("t", 0.0)}, {"states", Mine}};
			if (Reference.is_object() && Reference.contains("objects") && Reference["objects"].contains(Id))
			{
				const nlohmann::json& Theirs = Reference["objects"][Id]["states"];
				for (auto It = Theirs.begin(); It != Theirs.end(); ++It)
				{
					const double E = Num(It.value());
					if (std::isnan(E)) continue;
					++Compared;
					const double A = Mine.contains(It.key()) ? Num(Mine[It.key()]) : std::nan("");
					if (!Close(A, E)) Diffs.push_back(Id + "." + It.key() + " = " + std::to_string(A) + ", kami web " + std::to_string(E));
				}
			}
		}
		bool StepsOk = true;
		for (const nlohmann::json& S : Steps) StepsOk = StepsOk && S.value("ok", false);
		// kami web's own steps may fail on purpose (a refused link): compare step outcomes, not just ours.
		if (Reference.is_object() && Reference.contains("steps"))
		{
			StepsOk = true;
			const nlohmann::json& Ref = Reference["steps"];
			for (size_t I = 0; I < Ref.size(); ++I)
			{
				const std::string Step = Ref[I].value("step", std::string());
				for (const nlohmann::json& S : Steps)
					if (S.value("step", std::string()) == Step && S.value("ok", false) != Ref[I].value("ok", false)) StepsOk = false;
			}
		}
		Entry["steps"] = Steps;
		Entry["objects"] = Objects;
		Entry["compared"] = Compared;
		Entry["diffs"] = Diffs;
		Entry["same"] = Compared > 0 && Diffs.empty() && StepsOk;
		++Run;
		if (Entry["same"].get<bool>()) ++Same;
		UE_LOG(LogKamiTwin, Display, TEXT("%-40s %s  %d states compared, %d differ%s"), *Name,
			Entry["same"].get<bool>() ? TEXT("same") : TEXT("DIFF"), Compared, int32(Diffs.size()), StepsOk ? TEXT("") : TEXT(", steps differ"));
		for (const nlohmann::json& D : Diffs) UE_LOG(LogKamiTwin, Display, TEXT("    %s"), UTF8_TO_TCHAR(D.get<std::string>().c_str()));
		for (const nlohmann::json& S : Steps)
			if (!S.value("ok", false)) UE_LOG(LogKamiTwin, Display, TEXT("    step %s: %s"), UTF8_TO_TCHAR(S.value("step", std::string()).c_str()), UTF8_TO_TCHAR(S.value("error", std::string()).c_str()));
		Report.push_back(Entry);
	}
	UE_LOG(LogKamiTwin, Display, TEXT("KamiScene: %d/%d scenes end as in kami web"), Same, Run);
	if (!Out.IsEmpty())
	{
		FFileHelper::SaveStringToFile(UTF8_TO_TCHAR(nlohmann::json({{"same", Same}, {"scenes", Run}, {"results", Report}}).dump(1, ' ', false, nlohmann::json::error_handler_t::replace).c_str()), *Out, FFileHelper::EEncodingOptions::ForceUTF8WithoutBOM);
	}
	return Same == Run ? 0 : 1;
}
