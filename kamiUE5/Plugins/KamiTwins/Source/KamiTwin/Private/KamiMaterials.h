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
	enum EKind { Opaque, Translucent, Masked, Smoke };   // Smoke: a puff, Color x Glow, Opacity x Puff's alpha
	UMaterialInterface* Base(EKind Kind);
	/// A texture from a file (PNG, JPEG, EXR...), cached by path.
	UTexture2D* Texture(const FString& File);
	/// One of four soft puffs of smoke (white, the shape in its alpha).
	UTexture2D* Puff(int32 Which);
#if WITH_EDITOR
	/// Makes the surfaces and saves them into the plugin's Content (KamiMaterials commandlet).
	bool SaveAssets(FString& Report);
#endif
}
