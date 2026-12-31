// Copyright (c) 2026 jesus luque.
#include "KamiMcpServer.h"
#include "KamiMcpTools.h"
#include "KamiCore.h"
#include "KamiTwinModule.h"
#include "KamiTwinActor.h"
#include "KamiTwinLog.h"
#include "KamiTwinSettings.h"
#include "KamiTwinSubsystem.h"
#include "KamiView.h"
#include "Engine/Engine.h"
#include "Engine/World.h"
#include "HAL/FileManager.h"
#include "HttpPath.h"
#include "HttpServerModule.h"
#include "HttpServerRequest.h"
#include "HttpServerResponse.h"
#include "IHttpRouter.h"
#include "Misc/Base64.h"
#include "Misc/ConfigCacheIni.h"
#include "Misc/EngineVersionComparison.h"
#include "Misc/FileHelper.h"
#include "Misc/Paths.h"

#include "nlohmann/json.hpp"

using json = nlohmann::json;

namespace
{
struct FExtraTool
{
	FString Description, Schema;
	KamiMcpTools::FHandler Handler;
};
TMap<FString, FExtraTool>& ExtraTools()
{
	static TMap<FString, FExtraTool> Tools;
	return Tools;
}

	struct FInputError
	{
		std::string Message;
	};

	TSharedPtr<IHttpRouter> GRouter;
	FHttpRouteHandle GRoute;
	FHttpRouteHandle GGetRoute;
	int32 GPort = 0;

	std::string Utf8(const FString& S) { return std::string(TCHAR_TO_UTF8(*S)); }
	FString Tstr(const std::string& S) { return FString(UTF8_TO_TCHAR(S.c_str())); }

	/// Where the twins are: a game (PIE) world when one runs, else the editor's.
	UWorld* TwinWorld()
	{
		UWorld* Editor = nullptr;
		if (!GEngine) return nullptr;
		for (const FWorldContext& C : GEngine->GetWorldContexts())
		{
			if (!C.World()) continue;
			if (C.WorldType == EWorldType::PIE || C.WorldType == EWorldType::Game) return C.World();
			if (C.WorldType == EWorldType::Editor) Editor = C.World();
		}
		return Editor;
	}

	UKamiTwinSubsystem* Twins()
	{
		UWorld* W = TwinWorld();
		UKamiTwinSubsystem* S = W ? W->GetSubsystem<UKamiTwinSubsystem>() : nullptr;
		if (!S) throw FInputError{"no world to hold twins (open a level)"};
		return S;
	}

	json Door(const char* Method, const json& Args)
	{
		FString Out;
		if (!Twins()->Call(Method, Tstr(Args.dump()), Out)) throw FInputError{Utf8(Out)};
		return json::parse(Utf8(Out), nullptr, false);
	}

	json Selected()
	{
		UKamiTwinSubsystem* S = Twins();
		if (S->TwinIds().Num() == 0) return json(nullptr);
		return Door("list_objects", json::object()).value("selected", json(nullptr));
	}

	FString PackagesDir() { return GetDefault<UKamiTwinSettings>()->Packages(); }

	FString UsdaOf(const std::string& Id)
	{
		const FString I = Tstr(Id);
		return PackagesDir() / I / (I + TEXT(".usda"));
	}

	/// The object, opened (spawned in a row after the others) if it is not in the world yet; its id.
	std::string Ensure(const json& Object)
	{
		UKamiTwinSubsystem* S = Twins();
		if (Object.is_null())
		{
			const json Sel = Selected();
			if (!Sel.is_string()) throw FInputError{"no object is open: select_object(id) first"};
			return Sel.get<std::string>();
		}
		const std::string Id = Object.get<std::string>();
		if (S->TwinIds().Contains(Tstr(Id))) return Id;
		const FString File = UsdaOf(Id);
		if (!FPaths::FileExists(File)) throw FInputError{"no package " + Id + " in " + Utf8(PackagesDir())};
		float X = 0.f;
		for (const FString& Other : S->TwinIds())
		{
			if (AKamiTwinActor* A = S->ActorOf(Other))
			{
				FVector Origin, Extent;
				A->GetActorBounds(false, Origin, Extent);
				X = FMath::Max(X, float(Origin.X + Extent.X) + 20.f);
			}
		}
		FString Error;
		if (!S->SpawnTwin(File, FVector(X, 0.f, 0.f), 0.f, Error)) throw FInputError{Utf8(Error)};
		return Id;
	}

	json Tool(const std::string& Id, const std::string& Name, const json& Args)
	{
		return Door("tool", json{{"object", Id}, {"name", Name}, {"arguments", Args}});
	}

	json Without(json A, std::initializer_list<const char*> Keys)
	{
		for (const char* K : Keys) A.erase(K);
		return A;
	}

	/// kami-mcp's one-line summary of a result.
	std::string Line(const json& R)
	{
		if (!R.is_object()) return R.dump();
		std::string Out;
		const auto Add = [&](const std::string& S) { Out += (Out.empty() ? "" : " \xC2\xB7 ") + S; };
		if (R.contains("object") && R["object"].is_string()) Add(R["object"].get<std::string>());
		if (R.contains("action") && R["action"].is_string()) Add(R["action"].get<std::string>());
		if (R.contains("t") && R["t"].is_number())
		{
			char T[64];
			FCStringAnsi::Snprintf(T, sizeof(T), "t=%.3f s", R["t"].get<double>());
			Add(T);
		}
		if (R.contains("readout") && R["readout"].is_object())
		{
			const json& Ro = R["readout"];
			const json& En = Ro.contains("en") ? Ro["en"] : json::array();
			std::string Text;
			for (const json& L : En) if (L.is_string()) Text += (Text.empty() ? "" : " ") + L.get<std::string>();
			if (!Text.empty()) Add(Text);
		}
		return Out.empty() ? R.dump().substr(0, 200) : Out;
	}

	json Result(const json& R)
	{
		json Content = json::array({{{"type", "text"}, {"text", Line(R)}}, {{"type", "text"}, {"text", R.dump(-1, ' ', false, json::error_handler_t::replace)}}});
		json Out = {{"content", Content}};
		if (R.is_object()) Out["structuredContent"] = R;
		return Out;
	}

	json ObjectProp() { return {{"type", "string"}, {"description", "object id (default: the selected one)"}}; }
	json SettleProp() { return {{"type", "number"}, {"minimum", 0}, {"maximum", 60}, {"default", 0.5}, {"description", "seconds the session runs on after the action"}}; }

	json ToolList()
	{
		const json Obj = ObjectProp(), Settle = SettleProp();
		const auto T = [](const char* Name, const char* Desc, json Props, json Required = json::array()) {
			json Schema = {{"type", "object"}, {"properties", Props}};
			if (!Required.empty()) Schema["required"] = Required;
			return json{{"name", Name}, {"description", Desc}, {"inputSchema", Schema}};
		};
		json Tools = json::array({
			T("list_objects", "flexo's twin packages (id) and which are loaded in the Unreal world.", json::object()),
			T("remove_object", "Take an object out of the world: its links go, and its actor is destroyed.", {{"id", {{"type", "string"}}}}, {"id"}),
			T("select_object", "Load an object into the world (the plugin reads package/<id>/<id>.usda and spawns it) and make it the default for the other tools.", {{"id", {{"type", "string"}}}}, {"id"}),
			T("operate", "Operate one control: press (button), set (slider/rotary/...: value, over), toggle (on omitted = flip), release.",
				{{"object", Obj}, {"control", {{"type", "string"}}}, {"action", {{"type", "string"}, {"enum", {"press", "set", "toggle", "release"}}}}, {"value", {{"type", "number"}}},
				 {"over", {{"type", "number"}, {"minimum", 0}}}, {"on", {{"type", "boolean"}}}, {"hold_seconds", {{"type", "number"}, {"minimum", 0.01}, {"maximum", 600}, {"default", 0.15}}}, {"settle", Settle}}, {"control"}),
			T("advance", "Let time run (all objects in the world), controls held.", {{"object", Obj}, {"seconds", {{"type", "number"}, {"minimum", 0}, {"maximum", 3600}}}}, {"seconds"}),
			T("run_script", "Actions in twin_runtime's grammar, from now: '[t|+dt] press|hold|set|toggle|release|type|wait|key ...' (lines or ';').",
				{{"object", Obj}, {"script", {{"type", "string"}}}, {"settle", {{"type", "number"}, {"minimum", 0}, {"maximum", 60}, {"default", 1}}}, {"duration", {{"type", "number"}, {"minimum", 0}}}}, {"script"}),
			T("type_keys", "Type keys on an object with buttons (type <keys>).", {{"object", Obj}, {"keys", {{"type", "string"}}}, {"settle", Settle}}, {"keys"}),
			T("get_state", "States (all or the names given), controls, readout, active effects and port views.",
				{{"object", Obj}, {"names", {{"type", "array"}, {"items", {{"type", "string"}}}}}, {"effects", {{"type", "boolean"}, {"default", true}}}}),
			T("reset", "Back to init() for every object in the world (t = 0, links kept).", json::object()),
			T("describe", "What the object is and how to operate it (twin:doc:*), and its ports.", {{"object", Obj}, {"lang", {{"type", "string"}, {"enum", {"en", "es", "both"}}, {"default", "en"}}}}),
			T("list_controls", "The object's controls with their per-object tool and inputSchema (from its USD manifest).", {{"object", Obj}}),
			T("list_variants", "The object's factory finishes (colorway variantSet): slug, name, years, confidence, colour_basis, the default and the current one. Visual only.", {{"object", Obj}}),
			T("set_variant", "Show the object in another factory finish (a slug from list_variants). Visual only.", {{"object", Obj}, {"name", {{"type", "string"}, {"maxLength", 64}}}}, {"name"}),
			T("twin_ports", "Ports declared by an object (twin:port:*) or by all loaded objects, and their links.", {{"object", Obj}}),
			T("twin_connect", "Link an out-port to an in-port of the same kind: from \"<id>.<port>\" to \"<id>.<port>\" (both objects are loaded if needed).", {{"from", {{"type", "string"}}}, {"to", {{"type", "string"}}}}, {"from", "to"}),
			T("twin_disconnect", "Remove the link into an in-port \"<id>.<port>\".", {{"to", {{"type", "string"}}}}, {"to"}),
			T("twin_links", "Current links with what each receiver makes of them (receiving, why, shows).", json::object()),
			T("twin_view", "A picture of the Unreal world now (every loaded object), PNG.", {{"width", {{"type", "integer"}, {"minimum", 64}, {"maximum", 3840}, {"default", 1280}}}, {"height", {{"type", "integer"}, {"minimum", 64}, {"maximum", 2160}, {"default", 720}}}, {"unlit", {{"type", "boolean"}, {"default", false}, {"description", "base colour and emission only"}}}, {"object", {{"type", "string"}, {"description", "this object alone (default: all): the others neither show nor light it"}}}, {"focus", {{"type", "string"}, {"description", "frame only the meshes under these USD prims (comma list, e.g. main_shade,lower_shade); the rest still shows"}}}, {"elevation", {{"type", "number"}, {"default", 28}, {"minimum", -80}, {"maximum", 80}, {"description", "camera height in degrees; negative looks up from below"}}}, {"studio", {{"type", "number"}, {"default", 1}, {"minimum", 0}, {"maximum", 4}, {"description", "the studio's key and fill light x this (0: only the objects' own lamps)"}}}, {"floor", {{"type", "boolean"}, {"default", false}, {"description", "a grey floor under the objects (what their lamps light)"}}}, {"ev", {{"description", "exposure bias in stops, or \"auto\" (default): from the floor's brightest spot (the studio's lux by its slant plus the lamps' pools, their flux sent down), against the full studio at 0; never brighter"}}}}),
			T("list_flows", "flows this plugin can play: the example flows shipped with it (kami web's web/flows) and the .arch files of `dir` if given.",
				{{"dir", {{"type", "string"}, {"description", "a folder of .arch flows (e.g. the flow engine's examples)"}}}}),
			T("load_flow", "A flow played in the world, as kami web's Flow tab runs it: its Twin Function nodes become objects in a row (finish as variant), linked as their scripts' '# port' lines say, every script on one clock (kami web's flowscene.js). Then as load_scene.",
				{{"name", {{"type", "string"}, {"description", "a shipped flow (list_flows), e.g. twin-util-dx7-tivoli"}}}, {"path", {{"type", "string"}, {"description", "an .arch file instead"}}}, {"clear", {{"type", "boolean"}, {"default", true}}}}),
			T("load_scene", "A scene (the format kami web and the flow engine share: {objects:[{package, position, yaw, variant?}], links, script, settle?}) placed in the world (positions in metres) and its script run; returns each step and each object's final states.",
				{{"scene", {{"type", "object"}}}, {"path", {{"type", "string"}, {"description", "a scene .json file instead of `scene`"}}}, {"clear", {{"type", "boolean"}, {"default", true}, {"description", "take the objects already in the world out first"}}}}),
			T("live", "The world's clock: live (follows the wall clock, times speed) or held (moves only by advance and actions).", {{"on", {{"type", "boolean"}}}, {"speed", {{"type", "number"}, {"minimum", 0}, {"maximum", 100}}}}),
		});
		for (const TPair<FString, FExtraTool>& E : ExtraTools())
		{
			json Schema = json::parse(Utf8(E.Value.Schema), nullptr, false);
			if (Schema.is_discarded() || !Schema.is_object()) Schema = {{"type", "object"}};
			Tools.push_back({{"name", Utf8(E.Key)}, {"description", Utf8(E.Value.Description)}, {"inputSchema", Schema}});
		}
		const char* Compat[][2] = {{"toggle_on", "Switch the object on (generic action, AI2-THOR ToggleObjectOn / OmniGibson ToggledOn), mapped onto its real controls."},
			{"toggle_off", "Switch the object off (generic action, ToggleObjectOff), mapped onto its real controls."},
			{"open", "Open its lid / door / drawer to `openness` 0..1 (generic action, OpenObject)."},
			{"close", "Close its lid / door / drawer (generic action, CloseObject)."},
			{"fill", "Fill it with `liquid` (generic action, FillObjectWithLiquid / Filled)."},
			{"empty", "Empty its liquid (generic action, EmptyLiquidFromObject)."}};
		for (const auto& C : Compat)
		{
			json Props = {{"object", Obj}, {"settle", Settle}};
			if (std::string(C[0]) == "open") Props["openness"] = {{"type", "number"}, {"minimum", 0}, {"maximum", 1}};
			if (std::string(C[0]) == "fill") Props["liquid"] = {{"type", "string"}, {"maxLength", 64}};
			Tools.push_back(T(C[0], (std::string(C[1]) + " Objects that do not declare it (twin:compat) return an error naming what they support.").c_str(), Props));
		}
		return Tools;
	}

	FString FlowsDir() { return FPaths::GetPath(FKamiTwinModule::ScriptDir()) / TEXT("flows"); }

	json ListFlows(const json& A)
	{
		json Flows = json::array();
		FString Index;
		if (FFileHelper::LoadFileToString(Index, *(FlowsDir() / TEXT("index.json"))))
		{
			const json I = json::parse(Utf8(Index), nullptr, false);
			if (I.is_object())
				for (const json& F : I.value("flows", json::array()))
					Flows.push_back({{"name", F.value("file", std::string()).substr(0, F.value("file", std::string()).size() - 5)},
						{"title", F.value("title", std::string())}, {"description", F.value("description", std::string())}, {"twins", F.value("twins", json::array())}});
		}
		if (A.contains("dir"))
		{
			const FString Dir = Tstr(A["dir"].get<std::string>());
			TArray<FString> Files;
			IFileManager::Get().FindFiles(Files, *(Dir / TEXT("*.arch")), true, false);
			Files.Sort();
			for (const FString& F : Files) Flows.push_back({{"path", Utf8(Dir / F)}});
		}
		return {{"flows", Flows}};
	}

	json LoadScene(const json& A)
	{
		UKamiTwinSubsystem* S = Twins();
		json Scene = A.value("scene", json());
		if (A.contains("path"))
		{
			FString Text;
			if (!FFileHelper::LoadFileToString(Text, *Tstr(A["path"].get<std::string>()))) throw FInputError{"cannot read " + A["path"].get<std::string>()};
			Scene = json::parse(Utf8(Text), nullptr, false);
		}
		if (!Scene.is_object()) throw FInputError{"a scene is an object {objects, links, script}"};
		if (A.value("clear", true))
		{
			for (const FString& Id : S->TwinIds())
				if (AKamiTwinActor* Actor = S->ActorOf(Id)) Actor->Destroy();
		}
		json Steps = json::array();
		std::string First;
		const bool WasLive = S->bLive;
		S->bLive = false;   // the script's own clock, as kami-scene runs it
		for (const json& O : Scene.value("objects", json::array()))
		{
			const std::string Id = O.value("package", std::string());
			if (First.empty()) First = Id;
			const json P = O.value("position", json::array({0, 0, 0}));
			const FVector At(P[0].get<double>() * 100.0, -P[1].get<double>() * 100.0, P[2].get<double>() * 100.0);
			FString Error;
			const bool Ok = S->SpawnTwin(UsdaOf(Id), At, -O.value("yaw", 0.0), Error) != nullptr;
			Steps.push_back({{"step", "open " + Id}, {"ok", Ok}});
			if (!Ok) Steps.back()["error"] = Utf8(Error);
		}
		FString Ignored;
		S->Call(TEXT("tool"), TEXT("{\"name\":\"reset\",\"arguments\":{}}"), Ignored);
		for (const json& O : Scene.value("objects", json::array()))
		{
			if (O.contains("variant") && O["variant"].is_string())
			{
				try { Tool(O["package"].get<std::string>(), "set_variant", {{"name", O["variant"]}}); }
				catch (const FInputError& E) { Steps.push_back({{"step", "variant"}, {"ok", false}, {"error", E.Message}}); }
			}
		}
		for (const json& L : Scene.value("links", json::array()))
		{
			const std::string Link = L.get<std::string>();
			const size_t Arrow = Link.find("->");
			auto Trim = [](std::string X) { X.erase(0, X.find_first_not_of(" \t")); X.erase(X.find_last_not_of(" \t") + 1); return X; };
			json Step = {{"step", "link " + Link}, {"ok", true}};
			try { Door("twin_connect", {{"from", Trim(Link.substr(0, Arrow))}, {"to", Trim(Link.substr(Arrow + 2))}}); }
			catch (const FInputError& E) { Step["ok"] = false; Step["error"] = E.Message; }
			Steps.push_back(Step);
		}
		const double Settle = Scene.contains("settle") && Scene["settle"].is_number() ? Scene["settle"].get<double>() : -1.0;
		for (const json& L : Scene.value("script", json::array()))
		{
			// The same line rules as kami web's bin/kami-scene.mjs (kami::sceneLine), through the door.
			const std::string Line = L.get<std::string>();
			FString Out;
			const bool Ok = S->SceneLine(Tstr(First), Tstr(Line), Settle, Out);
			json Step = {{"step", Line}, {"ok", Ok}};
			if (!Ok) Step["error"] = Utf8(Out);
			Steps.push_back(Step);
		}
		json Objects = json::object();
		for (const json& O : Scene.value("objects", json::array()))
		{
			const std::string Id = O.value("package", std::string());
			try
			{
				const json G = Tool(Id, "get_state", json::object());
				Objects[Id] = {{"t", G.value("t", 0.0)}, {"readout", G.value("readout", json())}, {"states", G.contains("states") ? G["states"] : G.value("state", json())}};
			}
			catch (const FInputError&) {}
		}
		S->bLive = WasLive;
		bool All = true;
		for (const json& St : Steps) All = All && St.value("ok", false);
		return {{"ok", All}, {"steps", Steps}, {"objects", Objects}};
	}

	json CallTool(const std::string& Name, const json& A)
	{
		if (const int32 Left = Twins() ? Twins()->Opening() : 0; Left > 0 && Name != "list_objects")
			throw FInputError{"the level's kamis are still opening (" + std::to_string(Left) + " to go): try again in a moment"};
		if (const FExtraTool* E = ExtraTools().Find(Tstr(Name)))
		{
			FString Error;
			const FString Out = E->Handler(Tstr(A.dump()), Error);
			if (!Error.IsEmpty()) throw FInputError{Utf8(Error)};
			json R = json::parse(Utf8(Out), nullptr, false);
			if (R.is_discarded()) throw std::runtime_error("tool '" + Name + "' answered no JSON");
			return R;
		}
		UKamiTwinSubsystem* S = Twins();
		if (Name == "list_objects")
		{
			TArray<FString> Dirs;
			IFileManager::Get().FindFiles(Dirs, *(PackagesDir() / TEXT("*")), false, true);
			Dirs.Sort();
			const TArray<FString> Loaded = S->TwinIds();
			json Objects = json::array(), L = json::array();
			for (const FString& D : Dirs)
			{
				const FString File = PackagesDir() / D / (D + TEXT(".usda"));
				if (!FPaths::FileExists(File)) continue;
				Objects.push_back({{"id", Utf8(D)}, {"usd_mb", double(IFileManager::Get().FileSize(*File)) / 1.0e6}, {"loaded", Loaded.Contains(D)}});
			}
			for (const FString& D : Loaded) L.push_back(Utf8(D));
			return Result({{"objects", Objects}, {"loaded", L}, {"opening", S->Opening()}, {"selected", Selected()}, {"packages", Utf8(PackagesDir())}});
		}
		if (Name == "remove_object")
		{
			const std::string Id = A.value("id", std::string());
			AKamiTwinActor* Actor = S->ActorOf(Tstr(Id));
			if (!Actor) throw FInputError{Id + " is not in the world"};
			Actor->Destroy();
			json L = json::array();
			for (const FString& D : S->TwinIds()) L.push_back(Utf8(D));
			return Result({{"removed", Id}, {"objects", L}});
		}
		if (Name == "select_object")
		{
			const std::string Id = Ensure(A.value("id", json()));
			Door("select_object", {{"id", Id}});
			const json M = Door("manifest", {{"object", Id}});
			return Result({{"selected", Id}, {"server", M.value("server", std::string())}, {"from_usd", !M.value("derived", false)},
				{"tools", M.contains("tools") ? M["tools"].size() : 0}, {"title", M.value("title", json())}});
		}
		if (Name == "operate")
		{
			const std::string Id = Ensure(A.value("object", json()));
			if (A.value("action", std::string()) == "release")
				return Result(Tool(Id, "run_script", {{"script", "release " + A.value("control", std::string())}, {"settle", A.value("settle", 0.5)}}));
			json Args = Without(A, {"object"});
			Args["object"] = Id;
			return Result(Door("operate", Args));
		}
		if (Name == "advance" || Name == "run_script" || Name == "type_keys" || Name == "get_state" || Name == "describe" ||
			Name == "list_controls" || Name == "list_variants" || Name == "set_variant")
		{
			const std::string Id = Ensure(A.value("object", json()));
			return Result(Tool(Id, Name, Without(A, {"object"})));
		}
		if (Name == "reset")
		{
			const std::string Id = Ensure(A.value("object", json()));
			return Result(Tool(Id, "reset", json::object()));
		}
		if (Name == "toggle_on" || Name == "toggle_off" || Name == "open" || Name == "close" || Name == "fill" || Name == "empty")
		{
			const std::string Id = Ensure(A.value("object", json()));
			const json M = Door("manifest", {{"object", Id}});
			std::string ToolName = Name;
			for (const json& T : M.value("tools", json::array()))
				if (T.contains("_meta") && T["_meta"].value("twin/compat", std::string()) == Name) ToolName = T["name"].get<std::string>();
			return Result(Tool(Id, ToolName, Without(A, {"object"})));
		}
		if (Name == "twin_ports")
		{
			json Args = json::object();
			if (A.contains("object")) Args["object"] = Ensure(A["object"]);
			return Result({{"objects", Door("twin_ports", Args)}});
		}
		if (Name == "twin_connect")
		{
			for (const char* K : {"from", "to"})
			{
				const std::string Ref = A.value(K, std::string());
				const size_t Dot = Ref.rfind('.');
				if (Dot == std::string::npos) throw FInputError{"'" + Ref + "': expected \"<object id>.<port>\""};
				Ensure(Ref.substr(0, Dot));
			}
			return Result(Door("twin_connect", {{"from", A["from"]}, {"to", A["to"]}}));
		}
		if (Name == "twin_disconnect") return Result(Door("twin_disconnect", {{"to", A.value("to", std::string())}}));
		if (Name == "twin_links") return Result({{"links", Door("twin_links", json::object())}});
		if (Name == "twin_view")
		{
			TArray<uint8> Png;
			FString Error;
			float EvUsed = 0.f;
			FString Floored;
			const FString Only(UTF8_TO_TCHAR(A.value("object", std::string()).c_str()));
			if (!KamiView::Capture(TwinWorld(), A.value("width", 1280), A.value("height", 720), Png, Error, A.value("unlit", false), FString(UTF8_TO_TCHAR(A.value("object", std::string()).c_str())), FString(UTF8_TO_TCHAR(A.value("focus", std::string()).c_str())), A.value("elevation", 28.f), A.value("studio", 1.f), A.value("floor", false), A.contains("ev") && A["ev"].is_number() ? A["ev"].get<float>() : 0.f, !(A.contains("ev") && A["ev"].is_number()), &EvUsed, &Floored)) throw FInputError{Utf8(Error)};
			json Ids = json::array();
			for (const FString& D : S->TwinIds()) Ids.push_back(Utf8(D));
			return {{"content", json::array({{{"type", "image"}, {"data", Utf8(FBase64::Encode(Png))}, {"mimeType", "image/png"}},
				{{"type", "text"}, {"text", "objects: " + (Ids.empty() ? std::string("none") : Ids.dump()) + "; exposure bias " + std::to_string(EvUsed) + (Floored.IsEmpty() ? std::string() : " (" + Utf8(Floored) + ")") + Utf8(KamiView::Lamps(TwinWorld(), Only))}}})}};
		}
		if (Name == "load_scene") return Result(LoadScene(A));
		if (Name == "list_flows") return Result(ListFlows(A));
		if (Name == "load_flow")
		{
			const FString File = A.contains("path") ? Tstr(A["path"].get<std::string>())
				: FlowsDir() / Tstr(A.value("name", std::string())).Replace(TEXT(".arch"), TEXT("")) + TEXT(".arch");
			FString Text;
			if (!FFileHelper::LoadFileToString(Text, *File)) throw FInputError{"no flow " + Utf8(File) + " (list_flows names them)"};
			static kami::Player Converter;
			Converter.scriptDir = Utf8(FKamiTwinModule::ScriptDir());
			const kami::Result<std::string> Scene = kami::flowScene(Converter, Utf8(Text), Utf8(FPaths::GetCleanFilename(File)), Utf8(PackagesDir()));
			if (!Scene) throw FInputError{Scene.error};
			json Args = {{"scene", json::parse(Scene.value)}, {"clear", A.value("clear", true)}};
			json Out = LoadScene(Args);
			Out["flow"] = Utf8(FPaths::GetBaseFilename(File));
			Out["scene"] = Args["scene"];
			return Result(Out);
		}
		if (Name == "live")
		{
			if (A.contains("on")) S->bLive = A["on"].get<bool>();
			if (A.contains("speed")) S->Speed = A["speed"].get<float>();
			return Result({{"live", S->bLive}, {"speed", S->Speed}});
		}
		throw FInputError{"unknown tool '" + Name + "'"};
	}

	json Resources()
	{
		json Out = json::array();
		for (const FString& Id : Twins()->TwinIds())
		{
			const std::string I = Utf8(Id);
			for (const char* D : {"summary", "howto", "states", "laws", "limits", "sources"})
				Out.push_back({{"uri", "twin://" + I + "/doc/" + D}, {"name", I + " " + D}, {"mimeType", std::string(D) == "sources" ? "application/json" : "text/plain"}});
			Out.push_back({{"uri", "twin://" + I + "/examples"}, {"name", I + " examples"}, {"mimeType", "application/json"}});
			Out.push_back({{"uri", "twin://" + I + "/manifest"}, {"name", I + " manifest"}, {"mimeType", "application/json"}});
		}
		return Out;
	}

	json Rpc(const json& Msg)
	{
		const json Id = Msg.value("id", json());
		const std::string Method = Msg.value("method", std::string());
		const json Params = Msg.value("params", json::object());
		const auto Error = [&](int Code, const std::string& M) { return json{{"jsonrpc", "2.0"}, {"id", Id}, {"error", {{"code", Code}, {"message", M}}}}; };
		try
		{
			json Res;
			if (Method == "initialize")
			{
				const std::string Asked = Params.value("protocolVersion", std::string());
				const std::string V = Asked == "2025-06-18" || Asked == "2025-03-26" || Asked == "2024-11-05" ? Asked : "2025-06-18";
				Res = {{"protocolVersion", V}, {"serverInfo", {{"name", "kami-unreal"}, {"version", "0.1.0"}}},
					{"capabilities", {{"tools", json::object()}, {"resources", json::object()}}},
					{"instructions", "flexo's executable twins in one Unreal world (the KamiTwins plugin). list_objects, select_object(id), then operate / run_script / get_state (object defaults to the selected one). Ports: twin_ports, twin_connect(from \"<id>.<port>\", to \"<id>.<port>\"), twin_links. load_scene places a kami scene. twin_view shows the world."}};
			}
			else if (Method == "ping") Res = json::object();
			else if (Method == "tools/list") Res = {{"tools", ToolList()}};
			else if (Method == "tools/call")
			{
				try { Res = CallTool(Params.value("name", std::string()), Params.value("arguments", json::object())); }
				catch (const FInputError& E) { return Error(-32602, E.Message); }
				catch (const std::exception& E) { Res = {{"isError", true}, {"content", json::array({{{"type", "text"}, {"text", E.what()}}})}}; }
			}
			else if (Method == "resources/list") Res = {{"resources", Resources()}};
			else if (Method == "resources/read")
			{
				const std::string Uri = Params.value("uri", std::string());
				const size_t Start = Uri.rfind("twin://", 0) == 0 ? 7 : std::string::npos;
				if (Start == std::string::npos) throw FInputError{"not a twin:// uri"};
				const std::string Object = Uri.substr(Start, Uri.find('/', Start) - Start);
				Ensure(Object);
				const json R = Door("resource", {{"object", Object}, {"uri", Uri}});
				const bool Json = Uri.find("examples") != std::string::npos || Uri.find("manifest") != std::string::npos || Uri.find("sources") != std::string::npos;
				Res = {{"contents", json::array({{{"uri", Uri}, {"mimeType", Json ? "application/json" : "text/plain"}, {"text", R.value("text", std::string())}}})}};
			}
			else return Error(-32601, "no method " + Method);
			return {{"jsonrpc", "2.0"}, {"id", Id}, {"result", Res}};
		}
		catch (const FInputError& E) { return Error(-32602, E.Message); }
		catch (const std::exception& E) { return Error(-32000, E.what()); }
	}
}

FString FKamiMcpServer::Handle(const FString& Body)
{
	const json Msg = json::parse(Utf8(Body), nullptr, false);
	if (Msg.is_discarded()) return Tstr(json{{"jsonrpc", "2.0"}, {"id", nullptr}, {"error", {{"code", -32700}, {"message", "parse error"}}}}.dump());
	if (Msg.is_array())
	{
		json Out = json::array();
		for (const json& M : Msg)
			if (M.contains("id")) Out.push_back(Rpc(M));
		return Out.empty() ? FString() : Tstr(Out.dump(-1, ' ', false, json::error_handler_t::replace));
	}
	if (!Msg.contains("id")) return FString();   // a notification
	return Tstr(Rpc(Msg).dump(-1, ' ', false, json::error_handler_t::replace));
}

namespace
{
	bool Serve(const FHttpServerRequest& Request, const FHttpResultCallback& OnComplete)
	{
		FUTF8ToTCHAR Conv(reinterpret_cast<const ANSICHAR*>(Request.Body.GetData()), Request.Body.Num());
		const FString Text(Conv.Length(), Conv.Get());
		const FString Answer = FKamiMcpServer::Handle(Text);
		if (Answer.IsEmpty())
		{
			TUniquePtr<FHttpServerResponse> R = MakeUnique<FHttpServerResponse>();
			R->Code = EHttpServerResponseCodes::Accepted;
			OnComplete(MoveTemp(R));
			return true;
		}
		OnComplete(FHttpServerResponse::Create(Answer, TEXT("application/json")));
		return true;
	}

	bool Refuse(const FHttpServerRequest&, const FHttpResultCallback& OnComplete)
	{
		TUniquePtr<FHttpServerResponse> R = MakeUnique<FHttpServerResponse>();
		R->Code = EHttpServerResponseCodes::BadMethod;   // no server-sent events: every answer comes back on its POST
		OnComplete(MoveTemp(R));
		return true;
	}
}

bool FKamiMcpServer::Start(int32 Port)
{
	if (GRouter.IsValid()) return true;
	// Only this machine: the listener on this port binds 127.0.0.1 unless the project says otherwise.
	TArray<FString> Overrides;
	GConfig->GetArray(TEXT("HTTPServer.Listeners"), TEXT("ListenerOverrides"), Overrides, GEngineIni);
	const FString Mine = FString::Printf(TEXT("(Port=%d,BindAddress=\"127.0.0.1\")"), Port);
	if (!Overrides.ContainsByPredicate([Port](const FString& O) { return O.Contains(FString::Printf(TEXT("Port=%d"), Port)); }))
	{
		Overrides.Add(Mine);
		GConfig->SetArray(TEXT("HTTPServer.Listeners"), TEXT("ListenerOverrides"), Overrides, GEngineIni);
	}
	FHttpServerModule& Http = FHttpServerModule::Get();
	GRouter = Http.GetHttpRouter(Port, /*bFailOnBindFailure*/ true);
	if (!GRouter.IsValid())
	{
		UE_LOG(LogKamiTwin, Warning, TEXT("MCP: port %d is taken; no server"), Port);
		return false;
	}
#if UE_VERSION_OLDER_THAN(5, 4, 0)
	GRoute = GRouter->BindRoute(FHttpPath(TEXT("/mcp")), EHttpServerRequestVerbs::VERB_POST, &Serve);
	GGetRoute = GRouter->BindRoute(FHttpPath(TEXT("/mcp")), EHttpServerRequestVerbs::VERB_GET, &Refuse);
#else
	GRoute = GRouter->BindRoute(FHttpPath(TEXT("/mcp")), EHttpServerRequestVerbs::VERB_POST, FHttpRequestHandler::CreateStatic(&Serve));
	GGetRoute = GRouter->BindRoute(FHttpPath(TEXT("/mcp")), EHttpServerRequestVerbs::VERB_GET, FHttpRequestHandler::CreateStatic(&Refuse));
#endif
	Http.StartAllListeners();
	GPort = Port;
	UE_LOG(LogKamiTwin, Display, TEXT("MCP: kami-unreal serves http://127.0.0.1:%d/mcp"), Port);
	return true;
}

void FKamiMcpServer::Stop()
{
	if (GRouter.IsValid())
	{
		GRouter->UnbindRoute(GRoute);
		GRouter->UnbindRoute(GGetRoute);
	}
	GRouter.Reset();
}

void KamiMcpTools::Add(const FString& Name, const FString& Description, const FString& InputSchemaJson, FHandler Handler)
{
	ExtraTools().Add(Name, FExtraTool{Description, InputSchemaJson, MoveTemp(Handler)});
}

void KamiMcpTools::Remove(const FString& Name)
{
	ExtraTools().Remove(Name);
}
