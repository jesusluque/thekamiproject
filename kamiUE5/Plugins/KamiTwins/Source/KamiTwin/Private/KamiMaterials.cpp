// Copyright (c) 2026 jesus luque.
#include "KamiMaterials.h"
#include "KamiTwinLog.h"
#include "KamiTwinSettings.h"
#include "Engine/Texture2D.h"
#if WITH_EDITOR
#include "TextureCompiler.h"
#endif
#include "ImageCore.h"
#include "ImageUtils.h"
#include "TextureResource.h"
#include "Materials/Material.h"
#include "MaterialDomain.h"
#include "Materials/MaterialInterface.h"
#include "UObject/Package.h"
#include "UObject/UObjectGlobals.h"

#if WITH_EDITOR
#include "MaterialEditingLibrary.h"
#include "Materials/MaterialExpressionDepthFade.h"
#include "Materials/MaterialExpressionMultiply.h"
#include "Materials/MaterialExpressionScalarParameter.h"
#include "Materials/MaterialExpressionTextureSampleParameter2D.h"
#include "Materials/MaterialExpressionVectorParameter.h"
#include "AssetRegistry/AssetRegistryModule.h"
#include "Misc/PackageName.h"
#include "UObject/SavePackage.h"
#endif

namespace
{
	TMap<FString, TWeakObjectPtr<UTexture2D>> GTextures;
	TWeakObjectPtr<UMaterialInterface> GBase[4];
	const TCHAR* const Names[4] = {TEXT("M_KamiTwin"), TEXT("M_KamiTwin_Translucent"), TEXT("M_KamiTwin_Masked"), TEXT("M_KamiTwin_Smoke")};

#if WITH_EDITOR
	UMaterial* Make(KamiMaterials::EKind Kind, UObject* Outer, FName Name, EObjectFlags Flags)
	{
		UMaterial* M = NewObject<UMaterial>(Outer, Name, Flags);
		M->BlendMode = Kind == KamiMaterials::Translucent || Kind == KamiMaterials::Smoke ? BLEND_Translucent : Kind == KamiMaterials::Masked ? BLEND_Masked : BLEND_Opaque;
		M->DitherOpacityMask = Kind == KamiMaterials::Masked;   // the soft edge of a printed letter
		M->TwoSided = true;
		UTexture* White = LoadObject<UTexture>(nullptr, TEXT("/Engine/EngineResources/WhiteSquareTexture.WhiteSquareTexture"));
		auto Vector = [&](const TCHAR* Param, FLinearColor Default, int32 Y) {
			auto* E = Cast<UMaterialExpressionVectorParameter>(UMaterialEditingLibrary::CreateMaterialExpression(M, UMaterialExpressionVectorParameter::StaticClass(), -600, Y));
			E->ParameterName = Param;
			E->DefaultValue = Default;
			return E;
		};
		auto Scalar = [&](const TCHAR* Param, float Default, int32 Y) {
			auto* E = Cast<UMaterialExpressionScalarParameter>(UMaterialEditingLibrary::CreateMaterialExpression(M, UMaterialExpressionScalarParameter::StaticClass(), -300, Y));
			E->ParameterName = Param;
			E->DefaultValue = Default;
			return E;
		};
		auto Tex = [&](const TCHAR* Param, int32 Y) {
			auto* E = Cast<UMaterialExpressionTextureSampleParameter2D>(UMaterialEditingLibrary::CreateMaterialExpression(M, UMaterialExpressionTextureSampleParameter2D::StaticClass(), -600, Y));
			E->ParameterName = Param;
			E->Texture = White;
			return E;
		};
		auto Mul = [&](UMaterialExpression* A, const TCHAR* AOut, UMaterialExpression* B, const TCHAR* BOut, int32 Y) {
			UMaterialExpression* E = UMaterialEditingLibrary::CreateMaterialExpression(M, UMaterialExpressionMultiply::StaticClass(), -200, Y);
			UMaterialEditingLibrary::ConnectMaterialExpressions(A, AOut, E, TEXT("A"));
			UMaterialEditingLibrary::ConnectMaterialExpressions(B, BOut, E, TEXT("B"));
			return E;
		};
		if (Kind == KamiMaterials::Smoke)
		{
			M->TranslucencyLightingMode = TLM_VolumetricNonDirectional;
			UMaterialEditingLibrary::ConnectMaterialProperty(Vector(TEXT("Color"), FLinearColor(0.6f, 0.6f, 0.6f), 0), TEXT(""), MP_BaseColor);
			UMaterialEditingLibrary::ConnectMaterialProperty(Scalar(TEXT("Roughness"), 1.f, 500), TEXT(""), MP_Roughness);
			UMaterialEditingLibrary::ConnectMaterialProperty(Vector(TEXT("Glow"), FLinearColor::Black, 600), TEXT(""), MP_EmissiveColor);
			auto* Fade = Cast<UMaterialExpressionDepthFade>(UMaterialEditingLibrary::CreateMaterialExpression(M, UMaterialExpressionDepthFade::StaticClass(), -100, 1000));
			Fade->InOpacity.Connect(0, Mul(Tex(TEXT("Puff"), 1200), TEXT("A"), Scalar(TEXT("Opacity"), 1.f, 1000), TEXT(""), 1000));
			Fade->FadeDistance.Connect(0, Scalar(TEXT("Fade"), 2.f, 1400));
			UMaterialEditingLibrary::ConnectMaterialProperty(Fade, TEXT(""), MP_Opacity);
			UMaterialEditingLibrary::RecompileMaterial(M);
			return M;
		}
		UMaterialExpression* Base = Mul(Vector(TEXT("BaseColor"), FLinearColor(0.7f, 0.7f, 0.7f), 0), TEXT(""), Tex(TEXT("BaseColorTex"), 200), TEXT("RGB"), 0);
		UMaterialEditingLibrary::ConnectMaterialProperty(Base, TEXT(""), MP_BaseColor);
		UMaterialEditingLibrary::ConnectMaterialProperty(Scalar(TEXT("Metallic"), 0.f, 400), TEXT(""), MP_Metallic);
		UMaterialEditingLibrary::ConnectMaterialProperty(Scalar(TEXT("Roughness"), 0.5f, 500), TEXT(""), MP_Roughness);
		UMaterialExpression* Emissive = Mul(Vector(TEXT("Emissive"), FLinearColor::Black, 600), TEXT(""), Tex(TEXT("EmissiveTex"), 800), TEXT("RGB"), 600);
		UMaterialEditingLibrary::ConnectMaterialProperty(Emissive, TEXT(""), MP_EmissiveColor);
		if (Kind == KamiMaterials::Masked)
		{
			UMaterialEditingLibrary::ConnectMaterialProperty(Mul(Tex(TEXT("OpacityTex"), 1200), TEXT("A"), Scalar(TEXT("Opacity"), 1.f, 1000), TEXT(""), 1000), TEXT(""), MP_OpacityMask);
		}
		if (Kind == KamiMaterials::Translucent)
		{
			UMaterialEditingLibrary::ConnectMaterialProperty(Scalar(TEXT("Opacity"), 1.f, 1000), TEXT(""), MP_Opacity);
		}
		UMaterialEditingLibrary::RecompileMaterial(M);
		return M;
	}
#endif
}

UMaterialInterface* KamiMaterials::Base(EKind Kind)
{
	TWeakObjectPtr<UMaterialInterface>& Slot = GBase[Kind];
	if (Slot.IsValid()) return Slot.Get();
	UMaterialInterface* M = LoadObject<UMaterialInterface>(nullptr, *FString::Printf(TEXT("/KamiTwins/%s.%s"), Names[Kind], Names[Kind]), nullptr, LOAD_NoWarn | LOAD_Quiet);
#if WITH_EDITOR
	if (!M && GIsEditor)
	{
		M = Make(Kind, GetTransientPackage(), FName(*(FString(Names[Kind]) + TEXT("_Transient"))), RF_Transient | RF_Public);
	}
#endif
	if (!M) M = UMaterial::GetDefaultMaterial(MD_Surface);
	M->AddToRoot();
	Slot = M;
	return M;
}

#if WITH_EDITOR
bool KamiMaterials::SaveAssets(FString& Report)
{
	for (const EKind Kind : {Opaque, Translucent, Masked, Smoke})
	{
		const FString Name = Names[Kind];
		const FString PackagePath = TEXT("/KamiTwins/") + Name;
		if (FPackageName::DoesPackageExist(PackagePath))   // a package in use cannot be written over: delete the file to make it again
		{
			Report += Name + TEXT(" is there already\n");
			continue;
		}
		UPackage* Package = CreatePackage(*PackagePath);
		UMaterial* M = Make(Kind, Package, FName(*Name), RF_Public | RF_Standalone);
		FAssetRegistryModule::AssetCreated(M);
		Package->MarkPackageDirty();
		const FString File = FPackageName::LongPackageNameToFilename(PackagePath, FPackageName::GetAssetPackageExtension());
		FSavePackageArgs Args;
		Args.TopLevelFlags = RF_Public | RF_Standalone;
		if (!UPackage::SavePackage(Package, M, *File, Args))
		{
			Report = TEXT("could not save ") + File;
			return false;
		}
		Report += File + TEXT("\n");
	}
	return true;
}
#endif

UTexture2D* KamiMaterials::Puff(int32 Which)
{
	static TWeakObjectPtr<UTexture2D> Puffs[4];
	TWeakObjectPtr<UTexture2D>& Slot = Puffs[Which & 3];
	if (Slot.IsValid()) return Slot.Get();
	constexpr int32 N = 64;
	UTexture2D* T = UTexture2D::CreateTransient(N, N, PF_B8G8R8A8);
	FColor* Px = static_cast<FColor*>(T->GetPlatformData()->Mips[0].BulkData.Lock(LOCK_READ_WRITE));
	for (int32 Y = 0; Y < N; ++Y)
		for (int32 X = 0; X < N; ++X)
		{
			const FVector2D P((X + 0.5) / N * 2.0 - 1.0, (Y + 0.5) / N * 2.0 - 1.0);
			double Cloud = 0.0;
			for (int32 O = 0; O < 4; ++O) Cloud += FMath::PerlinNoise2D(P * (1.7 * (1 << O)) + FVector2D(13.7 * (Which + 1), 5.3 * O)) / (1 << O);
			// the noise eats into the round edge, and the rim of the square is always clear
			const double R = P.Size(), A = FMath::Clamp(1.0 - R + 0.45 * Cloud, 0.0, 1.0) * FMath::Clamp((1.0 - R) * 4.0, 0.0, 1.0);
			Px[Y * N + X] = FColor(255, 255, 255, uint8(255.0 * A * A * (3.0 - 2.0 * A)));
		}
	T->GetPlatformData()->Mips[0].BulkData.Unlock();
	T->NeverStream = true;
	T->AddressX = T->AddressY = TA_Clamp;
	T->UpdateResource();
	T->AddToRoot();
	Slot = T;
	return T;
}

UTexture2D* KamiMaterials::Texture(const FString& File)
{
	if (File.IsEmpty()) return nullptr;
	if (const TWeakObjectPtr<UTexture2D>* Found = GTextures.Find(File); Found && Found->IsValid()) return Found->Get();
	FImage Image;
	UTexture2D* T = nullptr;
	if (FImageUtils::LoadImage(*File, Image))
	{
		// Unreal keeps a picture read at run time uncompressed: 64 MB one of 4096 x 4096
		const int32 Most = GetDefault<UKamiTwinSettings>()->MaxTextureSize, Side = FMath::Max(Image.SizeX, Image.SizeY);
		if (Most > 0 && Side > Most)
			FImageCore::ResizeImageInPlace(Image, FMath::Max(1, int32(int64(Image.SizeX) * Most / Side)), FMath::Max(1, int32(int64(Image.SizeY) * Most / Side)));
		T = FImageUtils::CreateTexture2DFromImage(Image);
	}
	if (!T)
	{
		UE_LOG(LogKamiTwin, Warning, TEXT("texture %s could not be read"), *File);
		return nullptr;
	}
	// Not rooted: the materials that show it keep it, and it goes with the last of them.
#if WITH_EDITOR
	// In an editor the import goes through the texture compiler and streaming, which can leave the placeholder
	// (black) on screen: whole mips at once, never streamed, compiled now.
	T->NeverStream = true;
	T->UpdateResource();
	UTexture* const Compiled[] = {T};
	FTextureCompilingManager::Get().FinishCompilation(Compiled);
#endif
	GTextures.Add(File, T);
	return T;
}
