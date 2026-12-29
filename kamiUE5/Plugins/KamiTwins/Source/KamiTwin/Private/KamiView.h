// Copyright (c) 2026 jesus luque.
#pragma once
#include "CoreMinimal.h"

class UWorld;

namespace KamiView
{
	/// A picture of the world's twins: a scene capture framing every AKamiTwinActor from the front-left, above,
	/// as PNG. Unlit (base colour and emission) when the level has no light of its own.
	bool Capture(UWorld* World, int32 Width, int32 Height, TArray<uint8>& Png, FString& Error, bool bUnlit = false, const FString& Only = FString(), const FString& Focus = FString(), float Elevation = 28.f, float Studio = 1.f, bool bFloor = false, float Ev = 0.f, bool bAutoEv = false, float* EvUsed = nullptr, FString* Floored = nullptr);
	/// The twins' lamps as text: each light, where it is (world, cm), its lumens, and the parts that do not shadow it.
	FString Lamps(UWorld* World, const FString& Only = FString());
	/// The studio's lights aimed for a camera at Eye looking at Center (Right: the camera's right).
	void AimStudio(UWorld* World, const FVector& Eye, const FVector& Center, const FVector& Right);
	/// A studio for a level with no light of its own: a key and a fill light (transient: never saved).
	void EnsureStudio(UWorld* World);
}
