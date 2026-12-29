// Copyright (c) 2026 jesus luque.
using UnrealBuildTool;

public class KamiTwinEditor : ModuleRules
{
	public KamiTwinEditor(ReadOnlyTargetRules Target) : base(Target)
	{
		PCHUsage = PCHUsageMode.UseExplicitOrSharedPCHs;
		PublicDependencyModuleNames.AddRange(new string[] { "Core", "CoreUObject", "Engine" });
		PrivateDependencyModuleNames.AddRange(new string[]
		{
			"KamiTwin", "UnrealEd", "Slate", "SlateCore", "ToolMenus", "DesktopPlatform", "Json", "PropertyEditor", "InputCore",
			"UMG", "ImageWrapper", "RenderCore", "RHI", "Sequencer", "MovieScene", "MovieSceneTools", "MovieSceneTracks", "LevelSequence", "LevelSequenceEditor", "AssetRegistry",
			"LevelEditor", "Projects", "ImageCore", "DeveloperSettings",
		});
	}
}
