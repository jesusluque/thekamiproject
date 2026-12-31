// Copyright (c) 2026 jesus luque.
using System.IO;
using UnrealBuildTool;

public class KamiTwin : ModuleRules
{
	public KamiTwin(ReadOnlyTargetRules Target) : base(Target)
	{
		PCHUsage = PCHUsageMode.UseExplicitOrSharedPCHs;
		// OpenUSD and nlohmann/json throw.
		bEnableExceptions = true;
		bUseRTTI = true;

		PrivateIncludePaths.Add(Path.Combine(ModuleDirectory, "Private", "ThirdParty"));
		PrivateDefinitions.Add("_CRT_SECURE_NO_WARNINGS=1");
		PrivateDefinitions.Add("_CRT_NONSTDC_NO_DEPRECATE=1");

		PublicDependencyModuleNames.AddRange(new string[] { "Core", "CoreUObject", "Engine", "ProceduralMeshComponent", "MovieScene" });
		PrivateDependencyModuleNames.AddRange(new string[]
		{
			"KamiQuickJS", "Projects", "Json", "DeveloperSettings", "HTTPServer", "ImageCore", "ImageWrapper", "RenderCore", "RHI",
			// OpenUSD as the engine bundles it (USDCore): no other OpenUSD in the process.
			"UnrealUSDWrapper",
		});
		if (Target.bBuildEditor)
		{
			// The surface made in memory when the plugin carries no material asset.
			PrivateDependencyModuleNames.AddRange(new string[] { "UnrealEd", "MaterialEditor", "AssetRegistry" });
		}
	}
}
