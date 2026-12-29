// Copyright (c) 2026 jesus luque.
using System.IO;
using UnrealBuildTool;

// quickjs-ng 0.18.0, prebuilt as a static C library (src/, tools/build_quickjs.sh): it is C11 and not built under
// the engine's warnings. One .lib serves every engine version (C ABI, /MD).
public class KamiQuickJS : ModuleRules
{
	public KamiQuickJS(ReadOnlyTargetRules Target) : base(Target)
	{
		Type = ModuleType.External;
		PublicSystemIncludePaths.Add(Path.Combine(ModuleDirectory, "include"));
		if (Target.Platform == UnrealTargetPlatform.Win64)
		{
			PublicAdditionalLibraries.Add(Path.Combine(ModuleDirectory, "lib", "Win64", "kami_quickjs.lib"));
		}
	}
}
