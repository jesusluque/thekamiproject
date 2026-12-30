// Copyright (c) 2026 jesus luque.
#include "KamiPlumes.h"
#include "KamiMaterials.h"
#include "Components/MaterialBillboardComponent.h"
#include "UObject/Package.h"
#include "Components/SceneComponent.h"
#include "Engine/Texture2D.h"
#include "GameFramework/Actor.h"
#include "Math/RandomStream.h"
#include "Materials/MaterialInstanceDynamic.h"

bool FKamiPlume::Measure(const TArray<FVector>& Pts)
{
	if (Pts.Num() < 4) return false;
	const FBox B(Pts);
	const FVector Size = B.GetSize(), Mid = B.GetCenter();
	const double Long = Size.GetMax();
	// along its longest side; one that is wider than tall rises from its whole base
	FVector Ax = FVector::UpVector;
	bool bAxis = true;
	if (Size.Z < 0.95 * FMath::Max(Size.X, Size.Y))
	{
		if (Size.Z < 0.6 * FMath::Min(Size.X, Size.Y) || FMath::Abs(Size.X - Size.Y) < 0.15 * Size.X) bAxis = false;
		else Ax = Size.X > Size.Y ? FVector::ForwardVector : FVector::RightVector;
	}
	for (int32 K = 0; bAxis && K < 3; ++K)   // the line through the centres of its two halves (slanted jets)
	{
		FVector Lo = FVector::ZeroVector, Hi = FVector::ZeroVector;
		int32 A = 0, Z = 0;
		for (const FVector& P : Pts)
			if (FVector::DotProduct(P - Mid, Ax) < 0.0) { Lo += P; ++A; } else { Hi += P; ++Z; }
		if (!A || !Z) break;
		Ax = (Hi / Z - Lo / A).GetSafeNormal();
	}
	double T0 = DBL_MAX, T1 = -DBL_MAX;
	for (const FVector& P : Pts) { const double T = FVector::DotProduct(P, Ax); T0 = FMath::Min(T0, T); T1 = FMath::Max(T1, T); }
	const auto End = [&](bool bHigh, double& R) {
		FVector C = FVector::ZeroVector;
		TArray<const FVector*> In;
		for (const FVector& P : Pts)
		{
			const double T = FVector::DotProduct(P, Ax);
			if (bHigh ? T >= T1 - 0.12 * (T1 - T0) : T <= T0 + 0.12 * (T1 - T0)) { C += P; In.Add(&P); }
		}
		C /= FMath::Max(In.Num(), 1);
		R = 0.0;
		for (const FVector* P : In) R = FMath::Max(R, FVector::VectorPlaneProject(*P - C, Ax).Size());
		return C;
	};
	double Ra = 0.0, Rz = 0.0;
	FVector From = End(false, Ra);
	const FVector Top = End(true, Rz);
	if (bAxis && Rz < 0.75 * Ra && !(Ax.Z > 0.8 && Rz > 0.3 * Ra)) { From = Top; Ra = Rz; Ax = -Ax; }
	Pos = From;
	Dir = Ax;
	bJet = bSteam && bAxis;
	Radius = FMath::Min(Ra, 0.35 * FMath::Max(Size.X, Size.Y)) / 100.0;
	Width = FMath::Clamp((bSteam ? 5.0 : 3.0) * Long / 100.0, 0.12, 1.4);
	return true;
}

void FKamiPlume::Update(AActor* Air, double T, double Power, int32 Seed)
{
	const USceneComponent* At = Node.Get();
	if (!Air || !At) return;
	constexpr int32 Count = 48;
	const double Rise = 0.45 * FMath::Sqrt(9.81 * Width), Life = FMath::Clamp(1.3 * Width / Rise, 0.8, 4.0), Rate = Count / Life;
	const int64 Now = FMath::FloorToInt64(T * Rate), First = FMath::Max<int64>(Now - Count + 1, 0);
	const FTransform& W = At->GetComponentTransform();
	const FSlot Current{W.TransformPosition(Pos), W.TransformVectorNoScale(Dir).GetSafeNormal(), float(Power)};
	if (T < LastT)
		for (auto It = Slots.CreateIterator(); It; ++It) if (It.Key() > Now) It.RemoveCurrent();
	// What left while nobody looked (the clock jumped) left as it does now.
	for (int64 K = First; K <= Now; ++K) if (!Slots.Contains(K)) Slots.Add(K, Current);
	if (Slots.Num() > 20000)
		for (auto It = Slots.CreateIterator(); It; ++It) if (It.Key() < Now - 10000) It.RemoveCurrent();
	LastT = T;

	if (Puffs.Num() == 0) Puffs.SetNum(Count);
	for (int32 I = 0; I < Count; ++I)
	{
		const int64 K = Now - ((Now - I) % Count + Count) % Count;   // the beat this puff belongs to: it keeps it all its life
		const FSlot* S = K >= First ? Slots.Find(K) : nullptr;
		const double Age = T - K / Rate, F = Age / Life;
		const double Seen = S && F < 1.0 ? S->Power * FMath::SmoothStep(0.0, 0.1, F) * FMath::Pow(1.0 - F, 1.5) * (bSteam ? 0.45 : 0.55) : 0.0;
		FPuff& P = Puffs[I];
		UMaterialBillboardComponent* Sprite = P.Sprite.Get();
		if (Seen < 0.002)
		{
			if (Sprite) Sprite->SetVisibility(false);
			continue;
		}
		FRandomStream Rnd(int32(K * 7919 + Seed * 104729));
		const double Turn = Rnd.FRand() * 2.0 * PI, Off = Radius * FMath::Sqrt(Rnd.FRand()), Way = Rnd.FRand() * 2.0 * PI, Stray = 0.12 * Rnd.FRand();
		const int32 Shape = Rnd.RandRange(0, 3);
		const double H = Rise * Age * FMath::Min(1.0, 0.35 + F * 2.0);            // risen so far (m)
		const double Sway = 0.09 * H, Phase = 5.0 * H / Width - 1.3 * T + Seed;
		FVector Q(Off * FMath::Cos(Turn) + Sway * FMath::Sin(Phase) + Stray * H * FMath::Cos(Way),
			Off * FMath::Sin(Turn) + Sway * FMath::Cos(0.8 * Phase + 1.0) + Stray * H * FMath::Sin(Way), H);
		if (bJet)
		{
			const double Tau = 0.3 * Life;
			Q = FVector(Q.X, Q.Y, H * FMath::Min(1.0, F * 2.5)) + S->Dir * (1.1 * Rise * Tau * (1.0 - FMath::Exp(-Age / Tau)));
		}
		const double Half = 100.0 * (1.1 * Radius + 0.012 * Width + 0.2 * H);      // cm
		if (!Sprite)
		{
			UMaterialInstanceDynamic* Look = UMaterialInstanceDynamic::Create(KamiMaterials::Base(KamiMaterials::Smoke), Air);
			const float Grey = bSteam ? 0.9f : 0.42f;
			Look->SetVectorParameterValue(TEXT("Color"), FLinearColor(Grey, Grey, Grey * 1.03f));
			Sprite = NewObject<UMaterialBillboardComponent>(Air, NAME_None, RF_Transient);
			Sprite->SetupAttachment(Air->GetRootComponent());
			Sprite->SetUsingAbsoluteLocation(true);
			Sprite->SetCastShadow(false);
			Sprite->SetCollisionEnabled(ECollisionEnabled::NoCollision);
			Sprite->AddElement(Look, nullptr, false, float(Half), float(Half), nullptr);
			Sprite->RegisterComponent();
			P.Sprite = Sprite;
			P.Look = Look;
		}
		// A size is part of the sprite's drawing data, made again when it changes: only when it shows.
		if (const float Is = Sprite->Elements[0].BaseSizeX; FMath::Abs(Half - Is) > 0.04 * Is)
		{
			TArray<FMaterialSpriteElement> E = Sprite->Elements;
			E[0].BaseSizeX = E[0].BaseSizeY = float(Half);
			Sprite->SetElements(E);
		}
		Sprite->SetWorldLocation(S->Pos + Q * 100.0);
		if (UMaterialInstanceDynamic* Look = P.Look.Get())
		{
			Look->SetTextureParameterValue(TEXT("Puff"), KamiMaterials::Puff(Shape));
			Look->SetScalarParameterValue(TEXT("Opacity"), float(Seen));
			Look->SetScalarParameterValue(TEXT("Fade"), float(FMath::Max(0.3, 0.5 * Half)));
		}
		Sprite->SetVisibility(true);
	}
}
