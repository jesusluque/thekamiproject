// Copyright (c) 2026 jesus luque.
// The twins of one world (athenea's modules/twin Session, kinematic): one host, one clock.
#include "KamiCore.h"

#include "nlohmann/json.hpp"

#include <cmath>
#include <filesystem>
#include <fstream>
#include <regex>
#include <sstream>

namespace kami
{

Result<std::string> Player::open(const std::string& file)
{
	using R = Result<std::string>;
	Result<Twin> read = readTwin(file);
	if (!read) return R::Fail(read.error);
	Twin twin = std::move(read.value);
	const std::string id = twin.id;
	if (objects.count(id) != 0) return R::Fail("twin: " + id + " is already open");
	Result<std::string> block = blockOf(twin);
	if (!block) return block;
	if (!host)
	{
		auto made = Host::create(scriptDir);
		if (!made) return R::Fail(made.error);
		host = std::move(made.value);
	}
	nlohmann::json blockJson = nlohmann::json::parse(block.value);
	// No MuJoCo here yet: the bodies follow the logic's joints, as kami web's physics=kinematic.
	blockJson["physicsNote"] = "kinematic: the Unreal plugin does not simulate physics yet";
	objects[id] = std::move(twin);
	R opened = host->call("open", nlohmann::json{{"twin", blockJson}}.dump(-1, ' ', false, nlohmann::json::error_handler_t::replace));
	if (!opened)
	{
		objects.erase(id);
		return opened;
	}
	last = id;
	return opened;
}

Result<std::string> Player::close(const std::string& id)
{
	using R = Result<std::string>;
	if (!host) return R::Fail("twin: no twin is open");
	nlohmann::json arguments = nlohmann::json::object();
	if (!id.empty()) arguments["object"] = id;
	R closed = host->call("close_object", arguments.dump());
	if (!closed) return closed;
	const nlohmann::json answer = nlohmann::json::parse(closed.value, nullptr, false);
	const std::string gone = answer.is_object() ? answer.value("closed", std::string{}) : std::string{};
	objects.erase(gone);
	if (last == gone)
		last = answer.is_object() && answer.contains("selected") && answer["selected"].is_string() ? answer["selected"].get<std::string>() : std::string{};
	return closed;
}

Result<std::string> Player::call(const std::string& method, const std::string& argumentsJson)
{
	if (!host) return Result<std::string>::Fail("twin: no twin is open");
	return host->call(method, argumentsJson);
}

void Player::reset()
{
	host.reset();
	objects.clear();
	last.clear();
}

Result<std::string> sceneLine(Player& player, const std::string& firstId, const std::string& line, double settle)
{
	using R = Result<std::string>;
	static const std::regex Wait(R"(^wait\s+([\d.]+))");
	static const std::regex Tool(R"(^([\w-]+)\.(\w+)\s*(\{.*\})?\s*$)");
	static const std::regex Script(R"(^([\w-]+):\s*([\s\S]+)$)");
	static const std::regex Control(R"(^(press|set|toggle|hold|release|type)_?)");
	static const std::regex Timed(R"(^[+\d])");
	std::smatch m;
	std::string id, tool;
	nlohmann::json args = nlohmann::json::object();
	if (std::regex_search(line, m, Wait))
	{
		id = firstId;
		tool = "advance";
		args["seconds"] = std::stod(m[1].str());
	}
	else if (std::regex_match(line, m, Tool))
	{
		id = m[1].str();
		tool = m[2].str();
		if (m[3].matched)
		{
			args = nlohmann::json::parse(m[3].str(), nullptr, false);
			if (!args.is_object()) return R::Fail("not JSON: " + m[3].str());
		}
		if (settle >= 0 && !args.contains("settle") && std::regex_search(tool, Control)) args["settle"] = settle;
	}
	else if (std::regex_match(line, m, Script))
	{
		id = m[1].str();
		tool = "run_script";
		const std::string body = m[2].str();
		args["script"] = std::regex_search(body, Timed) ? body : "+0 " + body;
		args["settle"] = settle >= 0 ? settle : 0.0;
	}
	else
	{
		return R::Fail("not a step: " + line);
	}
	return player.call("tool", nlohmann::json{{"object", id}, {"name", tool}, {"arguments", args}}.dump());
}

}   // namespace kami

namespace kami
{
Result<std::string> flowNodes(const std::string& archText)
{
	using R = Result<std::string>;
	using nlohmann::json;
	const auto value = [](const json& p, const char* key) -> json { return p.contains(key) && p[key].is_object() && p[key].contains("v") ? p[key]["v"] : json(); };
	json nodes = json::array();
	static const std::regex nodeLine(R"(^\s*%%@node (\w+) (\{.*\})\s*$)");
	std::istringstream lines(archText);
	for (std::string line; std::getline(lines, line);)
	{
		if (!line.empty() && line.back() == '\r') line.pop_back();
		std::smatch m;
		if (!std::regex_match(line, m, nodeLine)) continue;
		const json node = json::parse(m[2].str(), nullptr, false);
		if (node.is_discarded()) return R::Fail("flow: a %%@node line is not JSON: " + m[1].str());
		const json p = node.value("params", json::object());
		const json twin = value(p, "twin");
		if (!twin.is_string() || twin.get<std::string>().empty()) continue;
		// path.basename(path.dirname(twin)): the package id
		std::string t = twin.get<std::string>();
		while (!t.empty() && (t.back() == '/' || t.back() == '\\')) t.pop_back();
		t = t.substr(0, t.find_last_of("/\\") == std::string::npos ? 0 : t.find_last_of("/\\"));
		const std::string pkg = t.substr(t.find_last_of("/\\") == std::string::npos ? 0 : t.find_last_of("/\\") + 1);
		json n = {{"pkg", pkg}};
		if (const json out = value(p, "output"); !out.is_null()) n["out"] = out;
		const json script = value(p, "script");
		n["script"] = script.is_string() ? script.get<std::string>() : std::string();
		const json dur = value(p, "duration");
		n["dur"] = dur.is_number() ? dur.get<double>() : dur.is_string() ? std::atof(dur.get<std::string>().c_str()) : 6.0;
		const json finish = value(p, "finish");
		n["finish"] = finish.is_string() ? finish.get<std::string>() : std::string();
		nodes.push_back(n);
	}
	if (nodes.empty()) return R::Fail("flow: no Twin Function node (a node whose params name a twin)");
	return R::Ok(nodes.dump());
}

Result<std::string> flowScene(Player& player, const std::string& archText, const std::string& archFileName, const std::string& packagesDir)
{
	using R = Result<std::string>;
	using nlohmann::json;
	const R read = flowNodes(archText);
	if (!read) return read;
	const json nodes = json::parse(read.value);
	if (!player.host)
	{
		auto made = Host::create(player.scriptDir);
		if (!made) return R::Fail(made.error);
		player.host = std::move(made.value);
	}
	R converted = player.host->call("flow_scene", json{{"nodes", nodes}}.dump());
	if (!converted) return converted;
	const json fs = json::parse(converted.value);
	std::vector<double> widths;
	double total = 0.0;
	for (const json& n : nodes)
	{
		const std::filesystem::path spec = std::filesystem::path(reinterpret_cast<const char8_t*>(packagesDir.c_str())) / n["pkg"].get<std::string>() / "spec.json";
		std::ifstream in(spec);
		const json sj = json::parse(in, nullptr, false);
		if (sj.is_discarded()) return R::Fail("flow: cannot read " + n["pkg"].get<std::string>() + "/spec.json");
		// [x, y, z], or by name; some objects (a lamp that opens and folds) do not say it: room for 40 cm
		const json size = sj.is_object() ? sj.value("overall_mm", json()) : json();
		const json* w = size.is_array() && !size.empty() ? &size[0] : nullptr;
		for (const char* k : {"x", "width", "w"}) if (!w && size.is_object() && size.contains(k)) w = &size[k];
		widths.push_back((w && w->is_number() ? w->get<double>() : 400.0) / 1000.0);
		total += widths.back();
	}
	const double gap = 0.08;
	const auto r3 = [](double x) { return std::floor(x * 1000.0 + 0.5) / 1000.0; };   // JS Math.round
	double x = -(total + gap * double(widths.size() - 1)) / 2.0;
	json objects = json::array();
	for (size_t i = 0; i < nodes.size(); ++i)
	{
		json o = {{"package", nodes[i]["pkg"]}, {"position", {r3(x + widths[i] / 2.0), 0, 0}}, {"yaw", 0}};
		if (!nodes[i]["finish"].get<std::string>().empty()) o["variant"] = nodes[i]["finish"];
		objects.push_back(o);
		x += widths[i] + gap;
	}
	const json scene = {{"objects", objects}, {"links", fs["links"]}, {"settle", 0}, {"script", fs["script"]},
		{"from", "archetype examples/" + archFileName}};
	return R::Ok(scene.dump());
}
}   // namespace kami
