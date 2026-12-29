// Copyright (c) 2026 jesus luque.
//
// The twins' core, engine-neutral (from athenea's modules/twin): a FLEXO DIGITAL TWIN as its package's USD declares it
// (flexo docs/SPEC.md, twin:api 1), the host that runs its logic (QuickJS, flexo's twin_runtime.mjs under kami's World
// and Session, unchanged) and the player that holds the twins of one world. Standard C++; Unreal sees it through
// UKamiWorldSubsystem.
#pragma once

#include <array>
#include <functional>
#include <map>
#include <memory>
#include <string>
#include <utility>
#include <vector>

namespace kami
{

/// A value or the reason there is none.
template <typename T>
struct Result
{
	bool ok = false;
	T value{};
	std::string error;
	static Result Ok(T v) { Result r; r.ok = true; r.value = std::move(v); return r; }
	static Result Fail(std::string e) { Result r; r.error = std::move(e); return r; }
	explicit operator bool() const { return ok; }
};

struct Control
{
	std::string id, kind, label, description;
	std::array<double, 2> range{0.0, 1.0};
	double rest = 0.0;
	std::string part, joint;
};

struct State
{
	std::string id, unit, description;
	double init = 0.0;
	bool hasMin = false, hasMax = false;
	double min = 0.0, max = 0.0;
};

struct Effect
{
	std::string name, kind, expression, parameter, state;
	std::vector<std::string> targets;
	bool hasColour = false;
	std::array<double, 3> colour{1.0, 1.0, 1.0};
	bool hasNits = false;
	double nits = 0.0;
	std::vector<std::string> follow;
	double scaleBase = 1.0;
	double lumensPerUnit = 0.0;   ///< light: twin:light:lumens_per_unit on its UsdLux prim (SPEC 0.9.0), 0 if none
	std::string arrayKey, arrayMesh;
	std::map<std::string, std::string> shaders;   ///< a material target's shaders by info:id
	std::vector<std::string> connected;           ///< their inputs fed by a connection
};

struct Joint
{
	std::string name, type, body0, body1;
	std::array<double, 3> position{0.0, 0.0, 0.0};
	std::array<double, 4> rotation{1.0, 0.0, 0.0, 0.0};   ///< (w, x, y, z); its X is the axis
	bool limited = false;
	double lower = 0.0, upper = 0.0, rest = 0.0, pitch = 0.0;
};

struct Twin
{
	std::string file, id, root;
	int api = 0;
	double fps = 30.0;
	int substeps = 20;
	std::string scriptJs, scriptPython, scriptSha256;
	bool scriptMatches = false;
	std::string manifest, compat, physics, sound;
	std::string variants, variantSet, variant;
	std::vector<std::string> variantNames;
	std::map<std::string, std::string> doc;     ///< twin:doc:<key>, and twin:examples as "examples"
	std::map<std::string, std::string> ports;   ///< twin:port:<name>, JSON each
	std::map<std::string, std::string> emulator;   ///< twin:emulator and twin:emulator:<key> (the emulated SoC)
	std::vector<Control> controls;
	std::vector<State> states;
	std::vector<Effect> effects;
	std::vector<Joint> joints;
	std::vector<std::string> bodies;            ///< prims under Bodies that carry a transform
	std::vector<std::array<double, 16>> bodyRest;   ///< their authored local transforms (row-major, column vectors)
};

/// The twin of a package's root layer, through the engine's OpenUSD.
Result<Twin> readTwin(const std::string& file);

std::string sha256(const std::string& bytes);

/// The twin as the JavaScript side takes it (kami's readTwin block). Refuses a script whose hash is not the declared
/// one (flexo SPEC 5.2).
Result<std::string> blockOf(const Twin& twin);

/// WHERE THE TWINS RUN: one QuickJS context holding flexo's runtime, kami's World and Session and the door
/// (Resources/js/kami_twin.mjs), with no file, no network and no module but those. `call(method, json) -> json`.
class Host
{
public:
	static Result<std::unique_ptr<Host>> create(const std::string& scriptDir);
	~Host();
	Host(const Host&) = delete;
	Host& operator=(const Host&) = delete;
	Result<std::string> call(const std::string& method, const std::string& argumentsJson);

private:
	Host() = default;
	struct Impl;
	std::unique_ptr<Impl> impl;
};

/// The twins of one world: one host, one clock; per twin what was read of its package.
struct Player
{
	std::string scriptDir;
	std::unique_ptr<Host> host;
	std::map<std::string, Twin> objects;
	std::string last;

	/// Opens a package's root layer into the world; returns its first frame (JSON). Kinematic: the joints follow the
	/// logic's joint effects and the controls' joints, as kami web's physics=kinematic.
	Result<std::string> open(const std::string& file);
	/// Takes a twin out (kami's World.remove); returns the door's answer.
	Result<std::string> close(const std::string& id);
	/// Any door method.
	Result<std::string> call(const std::string& method, const std::string& argumentsJson);
	void reset();
};

/// One line of a scene's script, as kami web's bin/kami-scene.mjs runs it: "wait <s>" (advance on the first object),
/// "<id>.<tool> {json}" (a tool call; a control's tool takes the scene's settle), "<id>: <script line>" (run_script,
/// "+0 " prefixed when it has no time, with the scene's settle, else 0). Returns the tool's answer.
/// `settle` < 0: the scene has none.
Result<std::string> sceneLine(Player& player, const std::string& firstId, const std::string& line, double settle);

/// A flow's Twin Function nodes: [{pkg, out, script, dur, finish}], JSON.
Result<std::string> flowNodes(const std::string& archText);

/// An Archetype flow (`.arch` text) as a kami scene, as kami web's bin/kami-arch-scene.mjs writes it: one object per
/// Twin Function node, in a row along x by its spec.json overall_mm (8 cm apart), its finish as variant; the links and
/// the one-clock script from kami web's flowscene.js (run in the player's QuickJS). `packagesDir` holds <id>/spec.json.
Result<std::string> flowScene(Player& player, const std::string& archText, const std::string& archFileName, const std::string& packagesDir);

}   // namespace kami
