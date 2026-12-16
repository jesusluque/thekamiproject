// Copyright (c) 2026 jesus luque.
#include "KamiView.h"
#include "KamiTwinActor.h"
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

bool KamiView::Capture(UWorld* World, int32 Width, int32 Height, TArray<uint8>& Png, FString& Error)
{
	if (!World)
	{
		Error = TEXT("no world");
		return false;
	}
	FBox Bounds(ForceInit);
	for (TActorIterator<AKamiTwinActor> It(World); It; ++It)
	{
		FVector Origin, Extent;
		It->GetActorBounds(false, Origin, Extent, true);
		if (!Extent.IsNearlyZero()) Bounds += FBox(Origin - Extent, Origin + Extent);
	}
	if (!Bounds.IsValid)
	{
		Bounds = FBox(FVector(-50.0), FVector(50.0));
	}
	bool bLit = false;
	for (TObjectIterator<ULightComponent> It; It; ++It)
	{
		if (It->GetWorld() == World && It->IsVisible()) { bLit = true; break; }
	}
	const float Fov = 40.f;
	const FVector Center = Bounds.GetCenter();
	const double Radius = FMath::Max(Bounds.GetExtent().Size(), 5.0);
	const FVector Dir = FVector(-1.0, -0.8, 0.55).GetSafeNormal();   // from the front-left, above (Unreal: +x forward)
	const double Distance = Radius / FMath::Tan(FMath::DegreesToRadians(Fov * 0.5)) * 1.1;
	const FVector Eye = Center - Dir * -Distance;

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
	if (!bLit) C->ShowFlags.SetLighting(false);
	C->CaptureScene();
	TArray<FColor> Pixels;
	FTextureRenderTargetResource* Resource = Target->GameThread_GetRenderTargetResource();
	const bool bRead = Resource && Resource->ReadPixels(Pixels);
	Camera->Destroy();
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
