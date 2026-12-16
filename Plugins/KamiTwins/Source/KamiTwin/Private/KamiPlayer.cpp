// Copyright (c) 2026 jesus luque.
// The twins of one world (athenea's modules/twin Session, kinematic): one host, one clock.
#include "KamiCore.h"

#include "nlohmann/json.hpp"

#include <regex>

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
