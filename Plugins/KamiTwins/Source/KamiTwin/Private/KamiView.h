// Copyright (c) 2026 jesus luque.
#pragma once
#include "CoreMinimal.h"

class UWorld;

namespace KamiView
{
	/// A picture of the world's twins: a scene capture framing every AKamiTwinActor from the front-left, above,
	/// as PNG. Unlit (base colour and emission) when the level has no light of its own.
	bool Capture(UWorld* World, int32 Width, int32 Height, TArray<uint8>& Png, FString& Error);
}
