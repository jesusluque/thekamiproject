// Copyright (c) 2026 jesus luque.
#pragma once

#include "CoreMinimal.h"
#include "Subsystems/WorldSubsystem.h"
#include "Templates/UniquePtr.h"
#include <string>
#include "KamiTwinSubsystem.generated.h"

class AKamiTwinActor;
namespace kami { struct Player; struct Twin; }

/**
 * THE WORLD OF TWINS of one Unreal world: kami's World (one clock, the links between ports) in one QuickJS context,
 * and the actors that show each twin. Live by default: the clock follows the wall clock (kami web's live mode), and
 * every tick each twin's frame (effects, joints, bodies) is applied to its actor. Every operation is a door call
 * (Resources/js/kami_twin.mjs): `Call("tool", {"object":"ph5","name":"get_state"})`.
 */
UCLASS()
class KAMITWIN_API UKamiTwinSubsystem : public UTickableWorldSubsystem
{
	GENERATED_BODY()
public:
	UKamiTwinSubsystem();
	virtual ~UKamiTwinSubsystem() override;

	virtual void Deinitialize() override;
	virtual void Tick(float DeltaTime) override;
	virtual TStatId GetStatId() const override;
	virtual bool IsTickableInEditor() const override { return true; }
	virtual ETickableTickType GetTickableTickType() const override { return ETickableTickType::Always; }

	/** One door method: list_objects, select_object, tool, operate, schedule, frame, step, manifest, resource,
	 *  twin_ports, twin_connect, twin_disconnect, twin_links, check_examples, sound, close_object. JSON in and out. */
	UFUNCTION(BlueprintCallable, Category = "Kami")
	bool Call(const FString& Method, const FString& ArgumentsJson, FString& Result);

	/** One line of a scene's script, as kami web's kami-scene runs it (wait / <id>.<tool> {json} / <id>: <actions>). */
	bool SceneLine(const FString& FirstId, const FString& Line, double Settle, FString& Result);

	/** Opens the package (`<id>.usda`) for `Actor`: the twin joins the world and the actor shows it. */
	bool OpenFor(AKamiTwinActor* Actor, const FString& File, FString& Error);
	/** Takes the twin out of the world. */
	void CloseTwin(const FString& Id);
	/** Spawns an actor for a package, at a place and yaw (degrees), and opens it. */
	UFUNCTION(BlueprintCallable, Category = "Kami")
	AKamiTwinActor* SpawnTwin(const FString& File, FVector Location, float Yaw, FString& Error);
	/** Every actor brought to its twin's frame now. */
	void RefreshAll();

	UFUNCTION(BlueprintCallable, Category = "Kami")
	TArray<FString> TwinIds() const;
	AKamiTwinActor* ActorOf(const FString& Id) const;
	const kami::Twin* TwinOf(const FString& Id) const;
	double Fps() const;

	/** Live: the clock follows the wall clock times Speed. Off: it moves only by advance/run_script calls. */
	UPROPERTY(BlueprintReadWrite, Category = "Kami")
	bool bLive = true;
	UPROPERTY(BlueprintReadWrite, Category = "Kami")
	float Speed = 1.f;

private:
	/** Applies a twin's frame to its actor, and its emulated LCD when it has one. */
	void Show(AKamiTwinActor* Actor, const FString& Id, const std::string& FrameJson);
	TUniquePtr<kami::Player> Player;
	TMap<FString, TWeakObjectPtr<AKamiTwinActor>> Actors;
	double Accum = 0.0;
	bool bInCall = false;
};
