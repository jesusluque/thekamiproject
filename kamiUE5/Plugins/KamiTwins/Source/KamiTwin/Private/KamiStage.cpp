// Copyright (c) 2026 jesus luque.
#include "KamiStage.h"
#include "KamiTwinLog.h"
#include "Misc/Paths.h"

#if USE_USD_SDK
#include "USDIncludesStart.h"
#include "pxr/base/gf/matrix4d.h"
#include "pxr/base/gf/vec2f.h"
#include "pxr/base/gf/vec3f.h"
#include "pxr/usd/sdf/assetPath.h"
#include "pxr/usd/usd/prim.h"
#include "pxr/usd/usd/primRange.h"
#include "pxr/usd/usd/stage.h"
#include "pxr/usd/usdGeom/imageable.h"
#include "pxr/usd/usdGeom/mesh.h"
#include "pxr/usd/usdGeom/metrics.h"
#include "pxr/usd/usdGeom/primvarsAPI.h"
#include "pxr/usd/usdGeom/xformable.h"
#include "pxr/usd/usdShade/connectableAPI.h"
#include "pxr/usd/usdShade/material.h"
#include "pxr/usd/usdShade/materialBindingAPI.h"
#include "pxr/usd/usdShade/shader.h"
#include "USDIncludesEnd.h"
#endif

FTransform KamiStage::ToUnreal(const FMatrix& G, double MetersPerUnit)
{
	// Row vectors both sides. Mirror y (S = diag(1,-1,1)): U = S G S; translation to centimetres.
	FMatrix U = G;
	for (int32 R = 0; R < 4; ++R)
	{
		for (int32 C = 0; C < 4; ++C)
		{
			const bool Flip = (R == 1) != (C == 1);
			U.M[R][C] = Flip ? -G.M[R][C] : G.M[R][C];
		}
	}
	const double K = 100.0 * MetersPerUnit;
	U.M[3][0] *= K;
	U.M[3][1] *= K;
	U.M[3][2] *= K;
	return FTransform(U);
}

#if USE_USD_SDK

PXR_NAMESPACE_USING_DIRECTIVE

namespace
{
	FString Str(const std::string& S) { return UTF8_TO_TCHAR(S.c_str()); }

	FMatrix FromGf(const GfMatrix4d& M)
	{
		FMatrix Out;
		for (int32 R = 0; R < 4; ++R)
			for (int32 C = 0; C < 4; ++C)
				Out.M[R][C] = M[R][C];
		return Out;
	}

	template <typename T>
	bool Input(const UsdShadeShader& Shader, const char* Name, T& Into)
	{
		const UsdShadeInput In = Shader.GetInput(TfToken(Name));
		return In && In.Get(&Into);
	}

	/// The file of the UsdUVTexture an input is connected to, resolved, or empty.
	FString TextureOf(const UsdShadeShader& Shader, const char* Name)
	{
		const UsdShadeInput In = Shader.GetInput(TfToken(Name));
		if (!In) return FString();
		UsdShadeConnectableAPI Source;
		TfToken SourceName;
		UsdShadeAttributeType SourceType;
		if (!In.GetConnectedSource(&Source, &SourceName, &SourceType)) return FString();
		const UsdShadeShader Tex(Source.GetPrim());
		TfToken Id;
		if (!Tex || !Tex.GetShaderId(&Id) || Id != TfToken("UsdUVTexture")) return FString();
		SdfAssetPath File;
		const UsdShadeInput FileIn = Tex.GetInput(TfToken("file"));
		if (!FileIn || !FileIn.Get(&File)) return FString();
		const std::string Resolved = File.GetResolvedPath().empty() ? File.GetAssetPath() : File.GetResolvedPath();
		return Str(Resolved);
	}

	/// The primvar a material's textures are laid out by (its UsdPrimvarReader_float2's varname): "st" but for a few,
	/// such as a TV's picture, on "st_screen".
	TfToken LayoutOf(const UsdPrim& Prim)
	{
		const UsdShadeMaterial Material = UsdShadeMaterialBindingAPI(Prim).ComputeBoundMaterial();
		if (Material)
		{
			for (const UsdPrim& Child : Material.GetPrim().GetChildren())
			{
				const UsdShadeShader S(Child);
				TfToken Id;
				if (!S || !S.GetShaderId(&Id) || Id != TfToken("UsdPrimvarReader_float2")) continue;
				TfToken Name;
				if (Input(S, "varname", Name) && !Name.IsEmpty()) return Name;
				std::string Text;
				if (Input(S, "varname", Text) && !Text.empty()) return TfToken(Text);
			}
		}
		return TfToken("st");
	}

	int32 MaterialFor(const UsdPrim& Prim, FKamiStageData& Out)
	{
		UsdShadeMaterialBindingAPI Binding(Prim);
		const UsdShadeMaterial Material = Binding.ComputeBoundMaterial();
		if (!Material) return INDEX_NONE;
		const FString Path = Str(Material.GetPath().GetString());
		if (const int32* Found = Out.MaterialIndex.Find(Path)) return *Found;
		FKamiMaterialData M;
		M.Path = Path;
		UsdShadeShader Surface = Material.ComputeSurfaceSource();
		if (!Surface)
		{
			for (const UsdPrim& Child : Material.GetPrim().GetChildren())
			{
				UsdShadeShader S(Child);
				TfToken Id;
				if (S && S.GetShaderId(&Id) && Id == TfToken("UsdPreviewSurface")) { Surface = S; break; }
			}
		}
		if (Surface)
		{
			M.PreviewShader = Str(Surface.GetPath().GetString());
			GfVec3f C;
			if (Input(Surface, "diffuseColor", C)) M.BaseColor = FLinearColor(C[0], C[1], C[2]);
			if (Input(Surface, "emissiveColor", C)) M.Emissive = FLinearColor(C[0], C[1], C[2]);
			float F;
			if (Input(Surface, "metallic", F)) M.Metallic = F;
			if (Input(Surface, "roughness", F)) M.Roughness = F;
			if (Input(Surface, "opacity", F)) M.Opacity = F;
			M.BaseColorTexture = TextureOf(Surface, "diffuseColor");
			M.EmissiveTexture = TextureOf(Surface, "emissiveColor");
			M.OpacityTexture = TextureOf(Surface, "opacity");   // printed labels: its alpha is the ink
			if (!M.BaseColorTexture.IsEmpty()) M.BaseColor = FLinearColor::White;
		}
		const int32 Index = Out.Materials.Add(M);
		Out.MaterialIndex.Add(Path, Index);
		return Index;
	}

	template <typename V>
	bool Primvar(const UsdGeomMesh& Mesh, const TfToken& Name, VtArray<V>& Values, TfToken& Interp)
	{
		const UsdGeomPrimvar P = UsdGeomPrimvarsAPI(Mesh.GetPrim()).GetPrimvar(Name);
		if (!P || !P.ComputeFlattened(&Values, UsdTimeCode::Default())) return false;
		Interp = P.GetInterpolation();
		return true;
	}

	/** Corners with the same place, normal and UV become one vertex: the procedural mesh keeps some 150 bytes of each in
	 *  memory, and three quarters of them are repeats. */
	void Weld(FKamiPrimData& P)
	{
		struct FCorner
		{
			FVector X, N;
			FVector2D U;
			bool operator==(const FCorner& O) const { return X == O.X && N == O.N && U == O.U; }
		};
		struct FKeys : TDefaultMapKeyFuncs<FCorner, int32, false>
		{
			static uint32 GetKeyHash(const FCorner& C) { return HashCombineFast(HashCombineFast(GetTypeHash(C.X), GetTypeHash(C.N)), GetTypeHash(C.U)); }
		};
		TMap<FCorner, int32, FDefaultSetAllocator, FKeys> Seen;
		Seen.Reserve(P.Positions.Num() / 3);
		int32 Kept = 0;
		for (int32& T : P.Triangles)
		{
			const FCorner C{P.Positions[T], P.Normals[T], P.UVs[T]};
			if (const int32* I = Seen.Find(C)) { T = *I; continue; }
			P.Positions[Kept] = C.X;          // Kept never passes T: the corners are read in order
			P.Normals[Kept] = C.N;
			P.UVs[Kept] = C.U;
			Seen.Add(C, Kept);
			T = Kept++;
		}
		P.Positions.SetNum(Kept);
		P.Normals.SetNum(Kept);
		P.UVs.SetNum(Kept);
	}

	void ReadMesh(const UsdGeomMesh& Mesh, double K, FKamiPrimData& P)
	{
		VtArray<GfVec3f> Points;
		VtArray<int> Counts, Indices;
		Mesh.GetPointsAttr().Get(&Points, UsdTimeCode::Default());
		Mesh.GetFaceVertexCountsAttr().Get(&Counts, UsdTimeCode::Default());
		Mesh.GetFaceVertexIndicesAttr().Get(&Indices, UsdTimeCode::Default());
		VtArray<GfVec3f> Normals;
		TfToken NormalInterp;
		if (Mesh.GetNormalsAttr().Get(&Normals, UsdTimeCode::Default()))
			NormalInterp = Mesh.GetNormalsInterpolation();
		else
			Primvar(Mesh, TfToken("normals"), Normals, NormalInterp);
		VtArray<GfVec2f> St;
		TfToken StInterp;
		if (!Primvar(Mesh, LayoutOf(Mesh.GetPrim()), St, StInterp) && !Primvar(Mesh, TfToken("st"), St, StInterp)) St.clear();
		VtArray<GfVec3f> Colours;
		TfToken ColourInterp;
		if (Primvar(Mesh, TfToken("displayColor"), Colours, ColourInterp) && Colours.size() > 0)
			P.DisplayColor = FLinearColor(Colours[0][0], Colours[0][1], Colours[0][2]);

		const auto Pos = [&](int Index) {
			const GfVec3f& V = Points[Index];
			return FVector(V[0] * K, -V[1] * K, V[2] * K);
		};
		const auto Attr = [&](const auto& Arr, const TfToken& Interp, int Face, int Corner, int Vertex) -> int {
			if (Arr.empty()) return -1;
			if (Interp == UsdGeomTokens->faceVarying) return Corner < int(Arr.size()) ? Corner : -1;
			if (Interp == UsdGeomTokens->uniform) return Face < int(Arr.size()) ? Face : -1;
			if (Interp == UsdGeomTokens->constant) return 0;
			return Vertex < int(Arr.size()) ? Vertex : -1;   // vertex, varying
		};
		int Corner = 0;
		for (int Face = 0; Face < int(Counts.size()); ++Face)
		{
			const int N = Counts[Face];
			for (int T = 1; T + 1 < N; ++T)
			{
				// USD's front faces wind counter-clockwise in a right-handed frame; mirrored into Unreal's left-handed
				// one the same order reads clockwise, which is Unreal's front: the order is kept.
				const int Corners[3] = {Corner, Corner + T, Corner + T + 1};
				for (const int C : Corners)
				{
					if (C >= int(Indices.size())) continue;
					const int V = Indices[C];
					if (V < 0 || V >= int(Points.size())) continue;
					P.Triangles.Add(P.Positions.Num());
					P.Positions.Add(Pos(V));
					const int NI = Attr(Normals, NormalInterp, Face, C, V);
					if (NI >= 0)
					{
						const GfVec3f& Nn = Normals[NI];
						P.Normals.Add(FVector(Nn[0], -Nn[1], Nn[2]).GetSafeNormal());
					}
					const int UI = Attr(St, StInterp, Face, C, V);
					P.UVs.Add(UI >= 0 ? FVector2D(St[UI][0], 1.0 - St[UI][1]) : FVector2D::ZeroVector);
				}
			}
			Corner += N;
		}
		// Normals missing or partial: flat ones.
		if (P.Normals.Num() != P.Positions.Num())
		{
			P.Normals.SetNum(P.Positions.Num());
			for (int32 I = 0; I + 2 < P.Positions.Num(); I += 3)
			{
				const FVector A = P.Positions[I], B = P.Positions[I + 1], C = P.Positions[I + 2];
				const FVector Nn = FVector::CrossProduct(C - A, B - A).GetSafeNormal();
				P.Normals[I] = P.Normals[I + 1] = P.Normals[I + 2] = Nn;
			}
		}
		Weld(P);
	}

	bool ReadStage(const FString& File, FKamiStageData& Out, FString& Error)
	{
		const UsdStageRefPtr Stage = UsdStage::Open(std::string(TCHAR_TO_UTF8(*File)), UsdStage::LoadAll);
		if (!Stage)
		{
			Error = TEXT("cannot open ") + File;
			return false;
		}
		UsdPrim Root = Stage->GetDefaultPrim();
		if (!Root)
		{
			for (const UsdPrim& P : Stage->GetPseudoRoot().GetChildren()) { Root = P; break; }
		}
		if (!Root)
		{
			Error = File + TEXT(" has no root prim");
			return false;
		}
		Out.Root = Str(Root.GetPath().GetString());
		Out.MetersPerUnit = UsdGeomGetStageMetersPerUnit(Stage);
		const double K = 100.0 * Out.MetersPerUnit;
		if (UsdGeomGetStageUpAxis(Stage) != UsdGeomTokens->z)
			UE_LOG(LogKamiTwin, Warning, TEXT("%s: up axis is not Z; shown as if it were"), *File);
		UsdPrimRange Range(Root);
		for (auto It = Range.begin(); It != Range.end(); ++It)
		{
			const UsdPrim& Prim = *It;
			const std::string Type = Prim.GetTypeName().GetString();
			// Not drawn: the twin's Function, materials, physics declarations, joints.
			if (Prim != Root && (Prim.GetName() == "Function" || Prim.GetName() == "Looks" || Prim.GetName() == "Joints" ||
				Type == "Material" || Type == "Shader" || Type == "PhysicsScene" || Type == "GeomSubset" ||
				Type.rfind("Physics", 0) == 0))
			{
				It.PruneChildren();
				continue;
			}
			const UsdGeomXformable Xf(Prim);
			const bool IsMesh = Prim.IsA<UsdGeomMesh>();
			const bool IsLight = Type.find("Light") != std::string::npos;
			if (!Xf && !IsMesh && Prim != Root && Type != "Scope" && !Type.empty())
			{
				It.PruneChildren();
				continue;
			}
			FKamiPrimData P;
			P.Path = Str(Prim.GetPath().GetString());
			const int32* Parent = Out.PrimIndex.Find(Str(Prim.GetParent().GetPath().GetString()));
			P.Parent = Parent ? *Parent : INDEX_NONE;
			GfMatrix4d Local(1.0);
			if (Xf)
			{
				bool Resets = false;
				Xf.GetLocalTransformation(&Local, &Resets, UsdTimeCode::Default());
			}
			P.LocalUsd = FromGf(Local);
			P.Local = KamiStage::ToUnreal(P.LocalUsd, Out.MetersPerUnit);
			TfToken Vis;
			const UsdGeomImageable Img(Prim);
			if (Img && Img.GetVisibilityAttr().Get(&Vis, UsdTimeCode::Default()))
				P.bVisible = Vis != UsdGeomTokens->invisible;
			// The object's own lights; those under Env are flexo's render studio (kami web leaves them out too).
			VtValue Role;
			if (const UsdAttribute A = Prim.GetAttribute(TfToken("fab:role")); A && A.Get(&Role, UsdTimeCode::Default()))
			{
				if (Role.IsHolding<std::string>()) P.Role = Str(Role.UncheckedGet<std::string>());
				else if (Role.IsHolding<TfToken>()) P.Role = Str(Role.UncheckedGet<TfToken>().GetString());
			}
			P.bLight = IsLight && !P.Path.StartsWith(Out.Root + TEXT("/Env/"));
			if (P.bLight)
			{
				GfVec3f Colour(1.f);
				if (const UsdAttribute A = Prim.GetAttribute(TfToken("inputs:color"))) A.Get(&Colour, UsdTimeCode::Default());
				P.LightColor = FLinearColor(Colour[0], Colour[1], Colour[2]);
				float Radius = 0.f, Cone = 0.f;
				if (const UsdAttribute A = Prim.GetAttribute(TfToken("inputs:radius"))) A.Get(&Radius, UsdTimeCode::Default());
				if (const UsdAttribute A = Prim.GetAttribute(TfToken("inputs:shaping:cone:angle"))) A.Get(&Cone, UsdTimeCode::Default());
				P.LightRadius = float(Radius * K);
				P.LightCone = Cone;
				VtValue Kelvin;
				if (const UsdAttribute A = Prim.GetAttribute(TfToken("twin:light:kelvin")); A && A.Get(&Kelvin, UsdTimeCode::Default()))
				{
					if (Kelvin.IsHolding<float>()) P.LightKelvin = Kelvin.UncheckedGet<float>();
					else if (Kelvin.IsHolding<double>()) P.LightKelvin = float(Kelvin.UncheckedGet<double>());
				}
			}
			if (IsMesh)
			{
				P.bMesh = true;
				ReadMesh(UsdGeomMesh(Prim), K, P);
				P.Material = MaterialFor(Prim, Out);
			}
			const int32 Index = Out.Prims.Add(MoveTemp(P));
			Out.PrimIndex.Add(Out.Prims[Index].Path, Index);
		}
		return true;
	}
}

bool KamiStage::Read(const FString& File, FKamiStageData& Out, FString& Error)
{
	try
	{
		return ReadStage(File, Out, Error);
	}
	catch (const std::exception& E)
	{
		Error = File + TEXT(": ") + UTF8_TO_TCHAR(E.what());
		return false;
	}
}

#else

bool KamiStage::Read(const FString& File, FKamiStageData& Out, FString& Error)
{
	Error = TEXT("this build has no OpenUSD (USE_USD_SDK=0)");
	return false;
}

#endif
