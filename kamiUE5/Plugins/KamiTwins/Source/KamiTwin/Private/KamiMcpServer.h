// Copyright (c) 2026 jesus luque.
//
// kami's MCP server inside Unreal: streamable HTTP (JSON-RPC 2.0, POST /mcp, JSON answers), on 127.0.0.1. The tools
// are kami-mcp's (bin/kami-mcp.mjs): list_objects, select_object, remove_object, operate, advance, run_script,
// type_keys, get_state, reset, describe, list_controls, list_variants, set_variant, the compat actions, twin_ports,
// twin_connect, twin_disconnect, twin_links, twin_view; plus load_scene. Each object's documentation, examples and
// manifest are resources (twin://<id>/...). Requests are served on the game thread, one at a time: the world has
// one clock.
#pragma once

#include "CoreMinimal.h"

class FKamiMcpServer
{
public:
	/// Starts serving on `Port`; false if the port could not be bound.
	static bool Start(int32 Port);
	static void Stop();
	/// One JSON-RPC message in, its answer out (empty for a notification). Public for tests.
	static FString Handle(const FString& Body);
};
