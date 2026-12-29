// Copyright (c) 2026 jesus luque.
#pragma once
#include "CoreMinimal.h"

class UMaterialInterface;
class UTexture2D;

namespace KamiMaterials
{
	/// The plugin's surface: UsdPreviewSurface as parameters (BaseColor x BaseColorTex, Metallic, Roughness, Opacity,
	/// Emissive x EmissiveTex); masked, what OpacityTex's alpha leaves (printed letters and logos).
	/// /KamiTwins/M_KamiTwin(_Translucent, _Masked) when the plugin carries them, else made in memory
	/// (editor builds).
	enum EKind { Opaque, Translucent, Masked };
	UMaterialInterface* Base(EKind Kind);
	/// A texture from a file (PNG, JPEG, EXR...), cached by path.
	UTexture2D* Texture(const FString& File);
#if WITH_EDITOR
	/// Makes the three surfaces and saves them into the plugin's Content (KamiMaterials commandlet).
	bool SaveAssets(FString& Report);
#endif
}
