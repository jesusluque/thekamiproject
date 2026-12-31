// Copyright (c) 2026 jesus luque.
//
// What the level shows of a package: its prims (Xforms and Meshes) with their authored local transforms and
// visibility, each mesh's triangles, and the UsdPreviewSurface of each material bound. Read once through the engine's
// OpenUSD and converted to Unreal's frame: centimetres, Z up, left-handed (USD's y negated).
#pragma once

#include "CoreMinimal.h"

struct FKamiMaterialData
{
	FString Path;                       ///< the Material prim
	FString PreviewShader;              ///< its UsdPreviewSurface prim, where effects write
	FLinearColor BaseColor = FLinearColor(0.7f, 0.7f, 0.7f);
	FLinearColor Emissive = FLinearColor::Black;
	float Metallic = 0.f, Roughness = 0.5f, Opacity = 1.f;
	FString BaseColorTexture;           ///< resolved file, or empty
	FString OpacityTexture;             ///< the file whose alpha is its opacity (a printed label), or empty
	FString EmissiveTexture;            ///< resolved file, or empty
};

struct FKamiPrimData
{
	FString Path;
	int32 Parent = INDEX_NONE;
	FTransform Local;                   ///< authored, in Unreal's frame
	FMatrix LocalUsd;                   ///< authored, USD row-vector convention, stage units (for poses)
	bool bVisible = true;               ///< its own visibility attribute (inherited is the actor's to compute)
	bool bMesh = false;
	FString Role;                       ///< fab:role (shell, glass, light, ...)
	bool bLight = false;                ///< a UsdLux light of the object's (not the render studio's under Env)
	FLinearColor LightColor = FLinearColor::White;   ///< inputs:color, linear
	float LightRadius = 0.f;            ///< inputs:radius, cm
	float LightKelvin = 0.f;            ///< twin:light:kelvin (SPEC 0.9.0), 0: inputs:color only
	float LightCone = 0.f;              ///< inputs:shaping:cone:angle, degrees (0: none, a point light)
	// A mesh: a vertex for each different place, normal and UV.
	TArray<FVector> Positions;
	TArray<FVector> Normals;
	TArray<FVector2D> UVs;
	TArray<int32> Triangles;
	int32 Material = INDEX_NONE;        ///< into FKamiStageData::Materials
	FLinearColor DisplayColor = FLinearColor(0.7f, 0.7f, 0.7f);
};

struct FKamiStageData
{
	FString Root;                       ///< the default prim's path
	double MetersPerUnit = 1.0;
	TArray<FKamiPrimData> Prims;        ///< parents before children
	TArray<FKamiMaterialData> Materials;
	TMap<FString, int32> PrimIndex;
	TMap<FString, int32> MaterialIndex;
};

namespace KamiStage
{
	/// Reads `File`; false with `Error` set when it cannot.
	bool Read(const FString& File, FKamiStageData& Out, FString& Error);

	/// USD row-vector matrix (stage units) -> Unreal transform (cm, y negated).
	FTransform ToUnreal(const FMatrix& UsdRowMatrix, double MetersPerUnit);
}
