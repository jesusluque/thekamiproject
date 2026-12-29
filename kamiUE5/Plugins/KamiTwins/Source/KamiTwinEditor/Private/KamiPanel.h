// Copyright (c) 2026 jesus luque.
// The Kami panel: a tab beside the Details with the open objects and their controls, the library, and the flows.
#pragma once

#include "CoreMinimal.h"

class AKamiTwinActor;
class UKamiTwinSubsystem;

namespace KamiPanel
{
extern const FName Tab;

/** The twins of the editor's world, or of the one that plays. */
UKamiTwinSubsystem* Twins();
/** Places a package in front of the camera (one already open is only selected); null and a notification if it fails. */
AKamiTwinActor* Add(const FString& File);

void Register(const FSimpleDelegate& OpenConsole);
void Unregister();
void Open();

/** A Level Sequence with a Kami Twin track (the MCP tool editor_sequence; in KamiTwinEditorModule.cpp). */
FString Sequence(const FString& ArgumentsJson, FString& Error);

/** For the MCP tool editor_panel: {page: objects|library|flows, object, search, add, flow, part, act}. */
FString Drive(const FString& ArgumentsJson, FString& Error);
}
