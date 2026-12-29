// Copyright (c) 2026 jesus luque.
// Tools another module adds to the plugin's MCP server (the editor module: editor_setup, editor_console, editor_capture).
#pragma once

#include "CoreMinimal.h"

namespace KamiMcpTools
{
/** Gets the tool's arguments as JSON text; returns the MCP tools/call result as JSON text (an object with "content").
 *  On bad input it sets Error and the answer is an error. Called on the game thread. */
using FHandler = TFunction<FString(const FString& ArgumentsJson, FString& Error)>;

KAMITWIN_API void Add(const FString& Name, const FString& Description, const FString& InputSchemaJson, FHandler Handler);
KAMITWIN_API void Remove(const FString& Name);
}
