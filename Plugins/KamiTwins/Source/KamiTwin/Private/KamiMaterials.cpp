// Copyright (c) 2026 jesus luque.
#include "KamiMaterials.h"
#include "KamiTwinLog.h"
#include "Engine/Texture2D.h"
#include "ImageUtils.h"
#include "Materials/Material.h"
#include "Materials/MaterialInterface.h"
#include "UObject/Package.h"
#include "UObject/UObjectGlobals.h"

#if WITH_EDITOR
#include "MaterialEditingLibrary.h"
#include "Materials/MaterialExpressionMultiply.h"
#include "Materials/MaterialExpressionScalarParameter.h"
#include "Materials/MaterialExpressionTextureSampleParameter2D.h"
#include "Materials/MaterialExpressionVectorParameter.h"
#endif

namespace
{
	TMap<FString, TWeakObjectPtr<UTexture2D>> GTextures;
	TWeakObjectPtr<UMaterialInterface> GBase[2];

#if WITH_EDITOR
	UMaterial* Make(bool bTranslucent)
	{
		const FName Name = bTranslucent ? TEXT("M_KamiTwin_Translucent_Transient") : TEXT("M_KamiTwin_Transient");
		UMaterial* M = NewObject<UMaterial>(GetTransientPackage(), Name, RF_Transient | RF_Public);
		M->BlendMode = bTranslucent ? BLEND_Translucent : BLEND_Opaque;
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
		UMaterialExpression* Base = Mul(Vector(TEXT("BaseColor"), FLinearColor(0.7f, 0.7f, 0.7f), 0), TEXT(""), Tex(TEXT("BaseColorTex"), 200), TEXT("RGB"), 0);
		UMaterialEditingLibrary::ConnectMaterialProperty(Base, TEXT(""), MP_BaseColor);
		UMaterialEditingLibrary::ConnectMaterialProperty(Scalar(TEXT("Metallic"), 0.f, 400), TEXT(""), MP_Metallic);
		UMaterialEditingLibrary::ConnectMaterialProperty(Scalar(TEXT("Roughness"), 0.5f, 500), TEXT(""), MP_Roughness);
		UMaterialExpression* Emissive = Mul(Vector(TEXT("Emissive"), FLinearColor::Black, 600), TEXT(""), Tex(TEXT("EmissiveTex"), 800), TEXT("RGB"), 600);
		UMaterialEditingLibrary::ConnectMaterialProperty(Emissive, TEXT(""), MP_EmissiveColor);
		if (bTranslucent)
		{
			UMaterialEditingLibrary::ConnectMaterialProperty(Scalar(TEXT("Opacity"), 1.f, 1000), TEXT(""), MP_Opacity);
		}
		UMaterialEditingLibrary::RecompileMaterial(M);
		return M;
	}
#endif
}

UMaterialInterface* KamiMaterials::Base(bool bTranslucent)
{
	TWeakObjectPtr<UMaterialInterface>& Slot = GBase[bTranslucent ? 1 : 0];
	if (Slot.IsValid()) return Slot.Get();
	UMaterialInterface* M = LoadObject<UMaterialInterface>(nullptr, bTranslucent ? TEXT("/KamiTwins/M_KamiTwin_Translucent.M_KamiTwin_Translucent") : TEXT("/KamiTwins/M_KamiTwin.M_KamiTwin"), nullptr, LOAD_NoWarn | LOAD_Quiet);
#if WITH_EDITOR
	if (!M) M = Make(bTranslucent);
#endif
	if (!M) M = UMaterial::GetDefaultMaterial(MD_Surface);
	M->AddToRoot();
	Slot = M;
	return M;
}

UTexture2D* KamiMaterials::Texture(const FString& File)
{
	if (File.IsEmpty()) return nullptr;
	if (const TWeakObjectPtr<UTexture2D>* Found = GTextures.Find(File); Found && Found->IsValid()) return Found->Get();
	UTexture2D* T = FImageUtils::ImportFileAsTexture2D(File);
	if (!T)
	{
		UE_LOG(LogKamiTwin, Warning, TEXT("texture %s could not be read"), *File);
		return nullptr;
	}
	T->AddToRoot();
	GTextures.Add(File, T);
	return T;
}
