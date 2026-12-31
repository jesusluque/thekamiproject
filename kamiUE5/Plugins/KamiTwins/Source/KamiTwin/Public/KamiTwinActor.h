// Copyright (c) 2026 jesus luque.
#pragma once

#include "CoreMinimal.h"
#include "GameFramework/Actor.h"
#include <string>
#include "Engine/EngineTypes.h"
#include "KamiTwinActor.generated.h"

class UMaterialInstanceDynamic;
class UTexture;
class UTexture2D;
class UProceduralMeshComponent;
struct FKamiStageData;
struct FKamiPlume;

/**
 * A FLEXO TWIN IN THE LEVEL: the package's prims as components (an Xform a scene component, a Mesh a procedural
 * mesh), its materials as dynamic instances of the plugin's surface, and each frame of its logic applied to them as
 * kami web and athenea apply it: visibility (and what follows it), joints (body pose x rest), emissive, colour,
 * material parameters, scale. The twin itself lives in the world's UKamiTwinSubsystem.
 */
UCLASS(ClassGroup = Kami, meta = (DisplayName = "Kami Twin"))
class KAMITWIN_API AKamiTwinActor : public AActor
{
	GENERATED_BODY()
public:
	AKamiTwinActor();

	/** The package's root layer: flexo's package/<id>/<id>.usda. */
	UPROPERTY(EditAnywhere, BlueprintReadOnly, Category = "Kami", meta = (FilePathFilter = "usda"))
	FFilePath Package;

	// What it is while open (from here on, and the components below) is not the undo's to bring back: an actor that
	// returns opens again.
	/** The twin's id once open (its root prim's name). */
	UPROPERTY(VisibleAnywhere, BlueprintReadOnly, Transient, NonTransactional, Category = "Kami")
	FString TwinId;

	/** What opening it said, when it failed. */
	UPROPERTY(VisibleAnywhere, BlueprintReadOnly, Transient, NonTransactional, Category = "Kami")
	FString Status;

	/** Multiplies what an emissive effect writes (a twin's lamps and screens are in its own units). */
	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "Kami")
	float EmissiveScale = 1.f;

	/** Multiplies the lumens of the twin's lights (its `light` effects, Unreal point lights in lumens). */
	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "Kami", meta = (ClampMin = "0"))
	float LightScale = 1.f;

	/** Smoke and steam that move, in place of the fixed shapes the package shows for them. */
	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "Kami")
	bool bMovingSmoke = true;

	/** The twin as it is now, for the Details panel (refreshed by the editor): its clock, hh:mm:ss. */
	UPROPERTY(VisibleAnywhere, BlueprintReadOnly, Transient, NonTransactional, Category = "Kami")
	FString Time;

	/** Each control's position, one per line. */
	UPROPERTY(VisibleAnywhere, BlueprintReadOnly, Transient, NonTransactional, Category = "Kami", meta = (MultiLine = true))
	FString Controls;

	/** Each state with its unit, one per line. */
	UPROPERTY(VisibleAnywhere, BlueprintReadOnly, Transient, NonTransactional, Category = "Kami", meta = (MultiLine = true))
	FString States;

	/** What a person would see now (the twin's readout sentences). */
	UPROPERTY(VisibleAnywhere, BlueprintReadOnly, Transient, NonTransactional, Category = "Kami", meta = (MultiLine = true))
	FString Readout;

	/** Opens Package (again). */
	UFUNCTION(BlueprintCallable, CallInEditor, Category = "Kami")
	void Open();
	/** Takes the twin out of the world and its components away. */
	UFUNCTION(BlueprintCallable, CallInEditor, Category = "Kami")
	void Close();

	/** Builds the components from a stage read. */
	void Build(const FKamiStageData& Stage);
	/** Applies a frame (the door's `frame` answer, JSON). */
	void ApplyFrame(const FString& FrameJson);
	/** Shows the emulated LCD (the door's `framebuffer` answer, JSON) on its screen part. */
	void ApplyFramebuffer(const FString& Json);
	/** What the screen shows now: the core's frames count and the effect's value (-1: nothing yet). */
	/** The box in the world of what is drawn now (cm), or of one part (its name) and what hangs from it. Not valid when there is none. */
	FBox DrawnBox(const FString& Part = FString()) const;
	/** The actor its smoke is made of (none until it smokes): not saved, not listed. */
	AActor* SmokeActor() const { return Smoke.Get(); }
	/** Shows what reaches a television (the door's `screen` answer, JSON) on its screen; {on: false} gives it its test card back. */
	void ApplyScreen(const FString& Json);
	/** The picture on the screen now (the door's `sig`); empty: its own test card. */
	FString ScreenSig;
	int64 FramebufferFrames = -1;
	double FramebufferValue = 0.0;

	/** A prim's component, by its USD path. */
	USceneComponent* ComponentOf(const FString& Path) const;
	/** The USD path of one of its components; empty if it is not one. */
	FString PathOf(const USceneComponent* Component) const;

	virtual void PostRegisterAllComponents() override;
	virtual void Destroyed() override;
	virtual void EndPlay(const EEndPlayReason::Type Reason) override;
#if WITH_EDITOR
	virtual void PostEditChangeProperty(FPropertyChangedEvent& Event) override;
	virtual void PostEditUndo() override;
#endif
	/** What a person at the editor should be told of (its panel listens). */
	static TMulticastDelegate<void(const FString&)> Problem;

public:
	/** World bounds of the meshes under a USD prim (its path, or a path ending as it does); false if none. */
	bool PrimBounds(const FString& Prim, FBox& Out) const;

private:
	UPROPERTY(Transient, NonTransactional)
	TArray<TObjectPtr<USceneComponent>> PrimComponents;
	UPROPERTY(Transient, NonTransactional)
	TArray<TObjectPtr<UMaterialInstanceDynamic>> Materials;

	TMap<FString, int32> IndexOf;           ///< prim path -> PrimComponents index
	TArray<int32> ParentOf;
	TArray<bool> OwnVisible;                ///< the stage's visibility, then the effects'
	TArray<FMatrix> RestUsd;                ///< authored local transforms (USD rows, stage units)
	TMap<FString, int32> MaterialOf;        ///< Material prim path, or its PreviewSurface's -> Materials index
	TMap<FString, FMatrix> ScaleFill;       ///< scale effects' fill, by target
	FString FramebufferTarget;              ///< the emulator_framebuffer effect's screen part
public:
	TArray<FString> Shadowless;             ///< parts that do not shadow the lamps (their emitter, glass, what holds the light)
private:
	UPROPERTY(Transient, NonTransactional)
	TObjectPtr<UTexture2D> FramebufferTexture;
	UPROPERTY(Transient, NonTransactional)
	TObjectPtr<UMaterialInstanceDynamic> FramebufferMaterial;
	UPROPERTY(Transient, NonTransactional)
	TObjectPtr<UTexture2D> ScreenTexture;
	UPROPERTY(Transient, NonTransactional)
	TObjectPtr<UTexture> ScreenCard;        ///< the test card the screen's material came with
	FString ScreenTarget;                   ///< the screen's material
	void FlattenScreen(UMaterialInterface* Mid);
	TArray<TSharedPtr<FKamiPlume>> Plumes;
	bool bPlumes = false;                   ///< looked for already
	TSet<int32> Replaced;                   ///< the fixed shapes the plumes stand for: not drawn
	TArray<bool> ShownNow;                  ///< what the stage and the effects show, those shapes included
	TWeakObjectPtr<AActor> Smoke;
	void FindPlumes(const std::string& Json);
	void UpdatePlumes(double T, const std::string& Json);
	void DropSmoke();
	double MetersPerUnit = 1.0;
	bool bOpening = false;

	void UpdateVisibility();
	void ClearComponents();
};
