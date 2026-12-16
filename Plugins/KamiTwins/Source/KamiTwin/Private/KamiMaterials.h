// Copyright (c) 2026 jesus luque.
#pragma once
#include "CoreMinimal.h"

class UMaterialInterface;
class UTexture2D;

namespace KamiMaterials
{
	/// The plugin's surface: UsdPreviewSurface as parameters (BaseColor x BaseColorTex, Metallic, Roughness, Opacity,
	/// Emissive x EmissiveTex). /KamiTwins/M_KamiTwin(_Translucent) when the plugin carries them, else made in memory
	/// (editor builds).
	UMaterialInterface* Base(bool bTranslucent);
	/// A texture from a file (PNG, JPEG, EXR...), cached by path.
	UTexture2D* Texture(const FString& File);
#if WITH_EDITOR
	/// Makes the two surfaces and saves them into the plugin's Content (KamiMaterials commandlet).
	bool SaveAssets(FString& Report);
#endif
}
