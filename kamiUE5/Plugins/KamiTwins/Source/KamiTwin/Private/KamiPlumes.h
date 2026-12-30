// Copyright (c) 2026 jesus luque.
#pragma once
#include "CoreMinimal.h"
#include "UObject/WeakObjectPtr.h"

class AActor;
class UMaterialBillboardComponent;
class UMaterialInstanceDynamic;
class USceneComponent;

/**
 * ONE SOURCE OF SMOKE OR STEAM of a twin, drawn as soft puffs that face the camera. Every puff is a function of the
 * twin's clock (when it left, from where, how strongly the source gave then), so a sequence scrubbed back or rendered
 * twice shows the same smoke.
 */
struct FKamiPlume
{
	FString Name;
	bool bSteam = false;
	bool bJet = false;                      ///< blown out along Dir (a spout) rather than just rising
	TArray<int32> Shapes;                   ///< the fixed shapes it stands for (component indices): hidden
	TWeakObjectPtr<USceneComponent> Node;   ///< what it moves with
	FVector Pos = FVector::ZeroVector;      ///< in Node's space
	FVector Dir = FVector::UpVector;
	double Radius = 0.01, Width = 0.3;      ///< m

	/** Measures the end the shapes come out of from their points in the world (kami web's core/plumes.js `mouth`). */
	bool Measure(const TArray<FVector>& Points);
	/** Shows it at time T (s) with this strength, as components of Air. */
	void Update(AActor* Air, double T, double Power, int32 Seed);

private:
	struct FSlot { FVector Pos, Dir; float Power; };
	struct FPuff { TWeakObjectPtr<UMaterialBillboardComponent> Sprite; TWeakObjectPtr<UMaterialInstanceDynamic> Look; };
	TMap<int64, FSlot> Slots;               ///< what left at each beat
	TArray<FPuff> Puffs;
	double LastT = -1.0;
};
