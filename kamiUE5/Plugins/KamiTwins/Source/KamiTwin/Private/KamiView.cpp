// Copyright (c) 2026 jesus luque.
#include "KamiView.h"
#include "KamiTwinActor.h"
#include "KamiTwinLog.h"
#include "Engine/Texture2D.h"
#include "UObject/Package.h"
#include "UObject/UObjectIterator.h"
#include "Components/LightComponent.h"
#include "Components/SceneCaptureComponent2D.h"
#include "Engine/SceneCapture2D.h"
#include "Engine/TextureRenderTarget2D.h"
#include "Engine/World.h"
#include "EngineUtils.h"
#include "IImageWrapper.h"
#include "IImageWrapperModule.h"
#include "Modules/ModuleManager.h"
#include "TextureResource.h"
#include "AssetCompilingManager.h"
#include "ShaderCompiler.h"
#include "RenderingThread.h"
#include "Components/DirectionalLightComponent.h"
#include "Components/SkyLightComponent.h"
#include "Engine/DirectionalLight.h"
#include "Engine/PostProcessVolume.h"
#include "Engine/StaticMesh.h"
#include "Engine/StaticMeshActor.h"
#include "Components/StaticMeshComponent.h"
#include "Materials/MaterialInstanceDynamic.h"
#include "KamiMaterials.h"
#include "Components/PointLightComponent.h"

bool KamiView::Capture(UWorld* World, int32 Width, int32 Height, TArray<uint8>& Png, FString& Error, bool bUnlit, const FString& Only, const FString& Focus, float Elevation, float Studio, bool bFloor, float Ev, bool bAutoEv, float* EvUsed, FString* Floored)
{
	if (!World)
	{
		Error = TEXT("no world");
		return false;
	}
	FBox Bounds(ForceInit);
	for (TActorIterator<AKamiTwinActor> It(World); It; ++It)
	{
		if (!Only.IsEmpty() && It->TwinId != Only) continue;
		if (!Focus.IsEmpty())
		{
			TArray<FString> Parts;
			Focus.ParseIntoArray(Parts, TEXT(","));
			for (const FString& P : Parts)
			{
				FBox Part;
				if (It->PrimBounds(P.TrimStartAndEnd(), Part)) Bounds += Part;
			}
			continue;
		}
		FVector Origin, Extent;
		It->GetActorBounds(false, Origin, Extent, true);
		if (!Extent.IsNearlyZero()) Bounds += FBox(Origin - Extent, Origin + Extent);
	}
	if (!Bounds.IsValid && !Focus.IsEmpty())
	{
		Error = TEXT("no mesh under ") + Focus;
		return false;
	}
	if (!Bounds.IsValid)
	{
		Bounds = FBox(FVector(-50.0), FVector(50.0));
	}
	bool bLit = false;
	for (TObjectIterator<ULightComponent> It; It; ++It)
	{
		if (It->GetWorld() != World) continue;
		UE_LOG(LogKamiTwin, Display, TEXT("view: light %s of %s, %.2f, visible %d"), *It->GetClass()->GetName(), *GetNameSafe(It->GetOwner()), It->Intensity, It->IsVisible() ? 1 : 0);
		if (It->IsVisible()) bLit = true;
	}
	UE_LOG(LogKamiTwin, Display, TEXT("view: lit %d, unlit %d, bounds %s"), bLit ? 1 : 0, bUnlit ? 1 : 0, *Bounds.ToString());
	const float Fov = 40.f;
	const FVector Center = Bounds.GetCenter();
	const double Radius = FMath::Max(Bounds.GetExtent().Size(), 5.0);
	// flexo's twins face -y in USD, +y here: the camera stands in front, to the left, above.
	const FVector Dir = FVector(-0.55, 1.0, 1.14 * FMath::Tan(FMath::DegreesToRadians(FMath::Clamp(Elevation, -80.f, 80.f)))).GetSafeNormal();
	// Unreal's FOV is horizontal: a picture wider than tall sees less vertically, and a tall object must fit that.
	const double HalfV = FMath::Atan(FMath::Tan(FMath::DegreesToRadians(Fov * 0.5)) * double(Height) / double(FMath::Max(Width, 1)));
	const double Half = FMath::Min(FMath::DegreesToRadians(Fov * 0.5), HalfV);
	const double Distance = Radius / FMath::Sin(Half) * 1.05;
	const FVector Eye = Center + Dir * Distance;

	FActorSpawnParameters Params;
	Params.ObjectFlags = RF_Transient;
	ASceneCapture2D* Camera = World->SpawnActor<ASceneCapture2D>(Eye, (Center - Eye).Rotation(), Params);
	if (!Camera)
	{
		Error = TEXT("could not place a camera");
		return false;
	}
	UTextureRenderTarget2D* Target = NewObject<UTextureRenderTarget2D>(GetTransientPackage());
	Target->RenderTargetFormat = RTF_RGBA8_SRGB;
	Target->ClearColor = FLinearColor(0.18f, 0.18f, 0.2f);
	Target->InitAutoFormat(Width, Height);
	Target->UpdateResourceImmediate(true);
	USceneCaptureComponent2D* C = Camera->GetCaptureComponent2D();
	C->FOVAngle = Fov;
	C->TextureTarget = Target;
	C->CaptureSource = SCS_FinalColorLDR;
	C->bCaptureEveryFrame = false;
	C->bCaptureOnMovement = false;
	// Only the twins (and their own lights' effect): not the level's pawn, floor or sky.
	C->PrimitiveRenderMode = ESceneCapturePrimitiveRenderMode::PRM_UseShowOnlyList;
	for (TActorIterator<AKamiTwinActor> It(World); It; ++It)
	{
		if (Only.IsEmpty() || It->TwinId == Only) { C->ShowOnlyActors.Add(*It); if (It->SmokeActor()) C->ShowOnlyActors.Add(It->SmokeActor()); }
	}
	// One object framed alone: the others' lamps off too, while the picture is taken (they would light it).
	TArray<ULightComponent*> Hushed;
	if (!Only.IsEmpty())
		for (TActorIterator<AKamiTwinActor> It(World); It; ++It)
		{
			if (It->TwinId == Only) continue;
			TArray<ULightComponent*> Ls;
			It->GetComponents<ULightComponent>(Ls);
			for (ULightComponent* L : Ls)
				if (L->IsVisible()) { L->SetVisibility(false); Hushed.Add(L); }
		}
	// At the objects' ground: their origin (flexo's floor is z = 0), or under them if they reach lower.
	double Ground = Bounds.Min.Z;
	for (TActorIterator<AKamiTwinActor> It(World); It; ++It)
	{
		if (!Only.IsEmpty() && It->TwinId != Only) continue;
		FVector O, E;
		It->GetActorBounds(false, O, E, true);
		Ground = FMath::Min(Ground, FMath::Min(It->GetActorLocation().Z, O.Z - E.Z));
	}
	// A floor under the objects (what their own lamps light), and the studio dimmed (`Studio` x its lux).
	AStaticMeshActor* Floor = nullptr;
	if (bFloor)
	{
		UStaticMesh* Plane = LoadObject<UStaticMesh>(nullptr, TEXT("/Engine/BasicShapes/Plane.Plane"));
		Floor = Plane ? World->SpawnActor<AStaticMeshActor>(FVector(Center.X, Center.Y, Ground - 0.1), FRotator::ZeroRotator, Params) : nullptr;
		if (Floor)
		{
			Floor->GetStaticMeshComponent()->SetMobility(EComponentMobility::Movable);
			Floor->GetStaticMeshComponent()->SetStaticMesh(Plane);
			Floor->SetActorScale3D(FVector(FMath::Max(Radius * 8.0, (Center.Z - Ground) * 6.0) / 100.0));
			UMaterialInstanceDynamic* Grey = UMaterialInstanceDynamic::Create(KamiMaterials::Base(KamiMaterials::Opaque), Floor);
			Grey->SetVectorParameterValue(TEXT("BaseColor"), FLinearColor(0.35f, 0.35f, 0.35f));
			Grey->SetScalarParameterValue(TEXT("Roughness"), 0.85f);
			Floor->GetStaticMeshComponent()->SetMaterial(0, Grey);
			C->ShowOnlyActors.Add(Floor);
		}
	}
	TArray<TPair<UDirectionalLightComponent*, float>> Dimmed;
	if (!FMath::IsNearlyEqual(Studio, 1.f))
	{
		for (TActorIterator<ADirectionalLight> It(World); It; ++It)
		{
			if (!It->Tags.Contains(TEXT("KamiStudioKey")) && !It->Tags.Contains(TEXT("KamiStudioFill"))) continue;
			if (UDirectionalLightComponent* D = Cast<UDirectionalLightComponent>(It->GetLightComponent()))
			{
				Dimmed.Add({D, D->Intensity});
				D->SetIntensity(D->Intensity * FMath::Max(Studio, 0.f));
			}
		}
	}
	// A fixed exposure (EV100 0), so that two pictures compare and the studio's few lux read as a lit room.
	C->PostProcessBlendWeight = 1.f;
	// A scene capture has eye adaptation off: then no exposure setting, bias included, reaches the picture.
	C->ShowFlags.SetEyeAdaptation(true);
	C->PostProcessSettings.bOverride_AutoExposureMethod = true;
	C->PostProcessSettings.AutoExposureMethod = AEM_Manual;
	C->PostProcessSettings.bOverride_AutoExposureBias = true;
	C->PostProcessSettings.AutoExposureBias = Ev;   // stops: a lamp in a dark room wants -3 or -4
	C->PostProcessSettings.bOverride_AutoExposureApplyPhysicalCameraExposure = true;
	C->PostProcessSettings.AutoExposureApplyPhysicalCameraExposure = 0;
	AimStudio(World, Eye, Center, Camera->GetActorRightVector());
	if (!bLit || bUnlit) C->ShowFlags.SetLighting(false);
	// Materials and textures made a moment ago may still be compiling (the engine draws its checker meanwhile),
	// and a light placed a moment ago has no shadow pages yet: wait for both, capture twice, keep the second.
	// Automatic exposure, from the light on the floor's brightest spot, against the full studio's at EV 0; never brighter.
	if (bAutoEv)
	{
		double Nominal = 0.0;
		// What the floor gets: the studio's lights by their slant; each lamp at its brightest spot, right below it (the
		// pool, not the room's average, sets the exposure), lm / 4 pi / r^2 as Unreal's point light gives it; the other
		// lamps there by distance and slant. Only the lamps lit now (an object framed alone: its own).
		TArray<const UPointLightComponent*> Lamps;
		for (TObjectIterator<UPointLightComponent> It; It; ++It)
		{
			const AKamiTwinActor* Owner = Cast<AKamiTwinActor>(It->GetOwner());
			if (It->GetWorld() != World || !Owner || !It->IsVisible() || It->Intensity <= 0.f) continue;
			if (!Only.IsEmpty() && Owner->TwinId != Only) continue;
			Lamps.Add(*It);
		}
		double Peak = 0.0;
		for (const UPointLightComponent* A : Lamps)
		{
			const FVector Spot(A->GetComponentLocation().X, A->GetComponentLocation().Y, Ground);
			double E = 0.0;
			for (const UPointLightComponent* B : Lamps)
			{
				const FVector D = (B->GetComponentLocation() - Spot) / 100.0;
				const double R2 = FMath::Max(D.SizeSquared(), 0.01);
				E += B->Intensity / (4.0 * UE_DOUBLE_PI) / R2 * FMath::Max(D.Z, 0.0) / FMath::Sqrt(R2);
			}
			Peak = FMath::Max(Peak, E);
		}
		auto Slant = [](const ADirectionalLight* L, double I) { return I * FMath::Max(FMath::Sin(-FMath::DegreesToRadians(L->GetActorRotation().Pitch)), 0.0); };
		double StudioNow = 0.0, StudioFull = 0.0;
		for (TActorIterator<ADirectionalLight> It(World); It; ++It)
		{
			if (!It->Tags.Contains(TEXT("KamiStudioKey")) && !It->Tags.Contains(TEXT("KamiStudioFill"))) continue;
			const ULightComponent* D = It->GetLightComponent();
			if (!D) continue;
			const TPair<UDirectionalLightComponent*, float>* Was = Dimmed.FindByPredicate([D](const TPair<UDirectionalLightComponent*, float>& X) { return X.Key == D; });
			StudioNow += Slant(*It, D->Intensity);
			StudioFull += Slant(*It, Was ? Was->Value : D->Intensity);
		}
		const double Lux = StudioNow + Peak;
		Nominal = StudioFull;
		UE_LOG(LogKamiTwin, Display, TEXT("view: floor %.1f lux at the brightest spot (studio %.1f of %.1f, %d lamps)"), Lux, StudioNow, StudioFull, Lamps.Num());
		if (Floored) *Floored = FString::Printf(TEXT("floor %.0f lux at the brightest spot from %d lamps"), Lux, Lamps.Num());
		Nominal = FMath::Max(Nominal, 1.0);
		// The tonemapper's shoulder sits some 4 stops over mid grey: the pool's peak may stand 2.5 stops over the full
		// studio's floor and still keep its gradient; only what is brighter is brought down.
		Ev = -float(FMath::Max(FMath::Log2(FMath::Max(Lux, Nominal) / Nominal) - 2.5, 0.0));
	}
	// The exposure as a gain on the scene's linear colour, before the tonemapper: a scene capture's own exposure
	// bias never reached its picture (manual or not, eye adaptation on or off).
	C->PostProcessSettings.AutoExposureBias = 0.f;
	C->PostProcessSettings.bOverride_ColorGain = true;
	C->PostProcessSettings.ColorGain = FVector4(FMath::Pow(2.f, Ev), FMath::Pow(2.f, Ev), FMath::Pow(2.f, Ev), 1.f);
	if (EvUsed) *EvUsed = Ev;
	UE_LOG(LogKamiTwin, Display, TEXT("view: exposure bias %.2f%s"), Ev, bAutoEv ? TEXT(" (auto)") : TEXT(""));
	FAssetCompilingManager::Get().FinishAllCompilation();
	if (GShaderCompilingManager) GShaderCompilingManager->FinishAllCompilation();
	C->CaptureScene();
	FlushRenderingCommands();
	FAssetCompilingManager::Get().FinishAllCompilation();
	if (GShaderCompilingManager) GShaderCompilingManager->FinishAllCompilation();
	C->CaptureScene();
	TArray<FColor> Pixels;
	FTextureRenderTargetResource* Resource = Target->GameThread_GetRenderTargetResource();
	const bool bRead = Resource && Resource->ReadPixels(Pixels);
	Camera->Destroy();
	if (Floor) Floor->Destroy();
	for (const TPair<UDirectionalLightComponent*, float>& D : Dimmed) D.Key->SetIntensity(D.Value);
	for (ULightComponent* L : Hushed) L->SetVisibility(true);
	if (!bRead || Pixels.Num() != Width * Height)
	{
		Error = TEXT("the capture could not be read (a renderer is needed: not under -nullrhi)");
		return false;
	}
	for (FColor& P : Pixels) P.A = 255;
	IImageWrapperModule& Images = FModuleManager::LoadModuleChecked<IImageWrapperModule>(TEXT("ImageWrapper"));
	TSharedPtr<IImageWrapper> Writer = Images.CreateImageWrapper(EImageFormat::PNG);
	Writer->SetRaw(Pixels.GetData(), Pixels.Num() * sizeof(FColor), Width, Height, ERGBFormat::BGRA, 8);
	const TArray64<uint8>& Encoded = Writer->GetCompressed();
	Png = TArray<uint8>(Encoded.GetData(), int32(Encoded.Num()));
	return true;
}

void KamiView::AimStudio(UWorld* World, const FVector& Eye, const FVector& Center, const FVector& Right)
{
	// The key light over the camera's left shoulder, the fill from its right.
	const double Distance = FVector::Dist(Eye, Center);
	for (TActorIterator<ADirectionalLight> It(World); It; ++It)
	{
		if (It->Tags.Contains(TEXT("KamiStudioKey")))
			It->SetActorRotation((Center - (Eye + FVector(0, 0, Distance * 0.6) - Right * Distance * 0.5)).Rotation());
		else if (It->Tags.Contains(TEXT("KamiStudioFill")))
			It->SetActorRotation((Center - (Eye + Right * Distance)).Rotation());
	}
}

FString KamiView::Lamps(UWorld* World, const FString& Only)
{
	FString Out;
	for (TActorIterator<AKamiTwinActor> It(World); It; ++It)
	{
		if (!Only.IsEmpty() && It->TwinId != Only) continue;
		TArray<UPointLightComponent*> Lights;
		It->GetComponents<UPointLightComponent>(Lights);
		for (const UPointLightComponent* L : Lights)
			Out += FString::Printf(TEXT("; %s lamp %s at %s, %.0f %s, visible %d, affects world %d, shadows %d, reach %.0f cm"),
				*It->TwinId, *L->GetName(), *L->GetComponentLocation().ToCompactString(), L->Intensity,
				L->IntensityUnits == ELightUnits::Lumens ? TEXT("lm") : L->IntensityUnits == ELightUnits::Candelas ? TEXT("cd") : TEXT("unitless"),
				L->IsVisible() ? 1 : 0, L->bAffectsWorld ? 1 : 0, L->CastShadows ? 1 : 0, L->AttenuationRadius);
		if (Lights.Num()) Out += FString::Printf(TEXT("; %s shadowless: %s"), *It->TwinId, *FString::Join(It->Shadowless, TEXT(", ")));
	}
	return Out;
}

void KamiView::EnsureStudio(UWorld* World)
{
	if (!World) return;
	FActorSpawnParameters Params;
	Params.ObjectFlags = RF_Transient;
	// Fixed exposure for the whole world (game, editor viewport, captures): an unbound post-process volume, manual,
	// bias 0, no physical camera. Added once, even where the level brings its own lights.
	bool bExposure = false;
	for (TActorIterator<APostProcessVolume> It(World); It; ++It) bExposure = bExposure || It->Tags.Contains(TEXT("KamiStudioExposure"));
	if (!bExposure)
	{
		if (APostProcessVolume* V = World->SpawnActor<APostProcessVolume>(FVector::ZeroVector, FRotator::ZeroRotator, Params))
		{
			V->Tags.Add(TEXT("KamiStudioExposure"));
#if WITH_EDITOR
			V->SetActorLabel(TEXT("KamiStudioExposure"));
#endif
			V->bUnbound = true;
			V->Priority = 1000.f;
			FPostProcessSettings& P = V->Settings;
			P.bOverride_AutoExposureMethod = true;
			P.AutoExposureMethod = AEM_Manual;
			P.bOverride_AutoExposureBias = true;
			P.AutoExposureBias = 0.f;
			P.bOverride_AutoExposureApplyPhysicalCameraExposure = true;
			P.AutoExposureApplyPhysicalCameraExposure = false;
		}
	}
	for (TObjectIterator<ULightComponent> It; It; ++It)
	{
		if (It->GetWorld() == World) return;
	}
	for (TObjectIterator<USkyLightComponent> It; It; ++It)
	{
		if (It->GetWorld() == World) return;
	}
	auto Light = [&](const TCHAR* Tag, float Lux, FRotator Rotation, bool bShadows, int32 Priority)
	{
		ADirectionalLight* L = World->SpawnActor<ADirectionalLight>(FVector(0, 0, 300), Rotation, Params);
		if (!L) return;
		L->Tags.Add(Tag);
#if WITH_EDITOR
		L->SetActorLabel(Tag);
#endif
		UDirectionalLightComponent* C = Cast<UDirectionalLightComponent>(L->GetLightComponent());
		C->SetMobility(EComponentMobility::Movable);
		C->SetIntensity(Lux);
		C->SetCastShadows(bShadows);
		// The key is the one directional light for forward shading, fog and translucency (no "competing" warning).
		C->ForwardShadingPriority = Priority;
		C->MarkRenderStateDirty();
	};
	Light(TEXT("KamiStudioKey"), 16.f, FRotator(-45.f, -60.f, 0.f), true, 1);
	Light(TEXT("KamiStudioFill"), 5.f, FRotator(-20.f, 150.f, 0.f), false, 0);
}
