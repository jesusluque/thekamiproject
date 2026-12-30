"""Which mechanism each SimReady asset has. A recipe takes the parts it knows; `rest` gives the others their own control.

Speeds, times, temperatures and pressures are typical figures for that kind of object, not NVIDIA's data: every law that
uses one is marked estimated.
"""
import math
import re

from .mech import n, dot

R = []


def of(*rx):
    def deco(f):
        R.append((re.compile("|".join(f"(?:{r})" for r in rx)), f))
        return f
    return deco


AIR = lambda full, db=62: ("500", db, full)              # noqa: E731  air noise of a fan at full speed


# ------------------------------------------------------------------ bins, lids, latches
@of(r"bin_waste_a0\d")
def pedal_bin(s):
    p, lid = s.f("pedal"), s.f("lid")
    s.press(p, "Pedal", "press it with the foot: the lid opens while it is held")
    s.opened_by(lid, f"min(abs({p}_pos) / {n(abs(s.C[p]['far']))}, 1)")
    s.say("The pedal lifts the lid through the rod; the lid closes softly when the foot lets go. The lid also opens by hand.")


@of(r"cleaning_trashcan_a01")
def pedal_bin2(s):
    p, lid = s.f("lever"), s.f("lid")
    s.press(p, "Pedal", "press it with the foot: the lid opens while it is held")
    s.opened_by(lid, f"min(abs({p}_pos) / {n(abs(s.C[p]['far']))}, 1)")
    s.direct(s.f("handle"), "Carrying handle")
    s.direct(s.f("handle1"), "Inner bucket handle")
    s.say("The pedal lifts the lid; it closes softly when the foot lets go.")


@of(r"storage_locker_double_bench")
def lockers(s):
    for d in s.across(s.free("door")):
        s.latched(d, [k for k in s.free("lock") if s.C[k]["ix"] == s.C[d]["ix"]])


@of(r"storage_toolbox_carry_hardcase|storage_toolbox_standard")
def toolbox(s):
    b = s.free("body|top")[0]
    s._names[b] = "Lid"
    s.latched(b, s.free("lock.*"))


@of(r"tray_sterilization")
def tray(s):
    for c in s.free("clip"):
        k = min(s.free("lock"), key=lambda k: abs(s.pos(k)[0] - s.pos(c)[0]) + abs(s.pos(k)[1] - s.pos(c)[1]))
        s.latched(c, [k])


@of(r"wire_machineguard|safety_firstaidcabinet|refrigerator_a01|equipment_rolling_tool_chest|servicetool_inflator_b01")
def door_lock(s):
    if s.asset.startswith("refrigerator"):
        for d in s.free("door"):
            k = min(s.free("locker") or [None], key=lambda k: abs(s.pos(k)[1] - s.pos(d)[1])) if s.free("locker") else None
            s.latched(d, [k] if k else [])
        s.toggle(s.f("switch"), "Power", "switches the refrigerator on and off", 1)
    elif s.free("door"):
        s.latched(s.free("door")[0], s.free("lock"))
    else:
        s.latched(s.f("cover"), s.free("lock"))


@of(r"wire_securityroom")
def cage_door(s):
    s.latched(s.f("door_body"), [s.f("door_lock"), s.f("door_latch")])


@of(r"servicetool_line_disconnectkit")
def kit(s):
    s.latched(s.f("lid"), [s.f("button")])


@of(r"env_door_woodenold")
def room_door(s):
    d, h = s.f("doorbase"), s.free("handle")
    dr = s.direct(d, "Door")
    s.control("handle", "slider", "Handle", 0, 45, 0, "turns the handle, in degrees; opening the door also does", h[0])
    for c in h:
        s.place(c, f"{-1 if s.C[c]['j']['ax'][0] > 0 else 1} * max(handle, 45 * min(1, {dr} / 4) * (1 if {dr} < 8 else 0))", "both sides are on the same spindle", 0.08)
    s.say("Both handles share a spindle; the handle turns to withdraw the latch when the door is opened.")


@of(r"electrical_power_shutoff")
def shutoff(s):
    for b in s.across(s.free("button"), 1):
        lid = min(s.free("lid"), key=lambda k: abs(s.pos(k)[1] - s.pos(b)[1]))
        side = "left" if s.pos(b)[1] < s.mid[1] else "right"
        s.toggle(b, f"Emergency stop, {side}", "push it in to cut the power; its cover lifts first")
        s.opened_by(lid, b, 0.08)
    a = [c["id"] for c in s.controls if c["kind"] == "toggle"]
    s.state("supply_on", "bool", "the machine has power", 1)
    s.law("supply_on", "set", f"0 if {' or '.join(x + ' > 0.5' for x in a)} else 1", "either stop cuts the power", False)
    s.say("Either button cuts the power (supply_on goes to 0) until both are out again; each has a cover that lifts.")


# ------------------------------------------------------------------ fans and other motors
@of(r"appliance_fan_vintage")
def table_fan(s):
    k = s.across(s.free("button"), 1)
    s.keys(k, [0, 1, 2, 3], "speed_set", "fan speed", ["Off", "Speed 1", "Speed 2", "Speed 3"])
    s.motor("fan", [s.f("propeller")], "0 if speed_set < 0.5 else 500 + 250 * speed_set", 0.8, 2.2, "speed of the blades", AIR(1250, 58), (1, 34, 1250))
    s.direct(s.f("cover"), "Turn the head")
    s.say("The four keys are interlocked: off and three speeds. The key pressed stays in, the blades run up and coast down.")


@of(r"climate_shopfan_flooraxial")
def drum_fan(s):
    k = s.f("switch")
    s.control(k, "slider", "Speed knob", 0, 2, 0, "0 = off, 1 = low, 2 = high", k)
    s.place(k, f"-90 + 90 * floor({k} + 0.5)", "three positions", 0.05)
    s.motor("fan", [s.f("blades")], f"(0 if {k} < 0.5 else (720 if {k} < 1.5 else 1100))", 1.2, 4, "speed of the blades", AIR(1100, 70), (1, 48, 1100))
    s.direct(s.f("frame2"), "Tilt the drum")
    s.say("The knob gives two speeds; the heavy blades take seconds to stop.")


@of(r"climate_shopfan_pedestal")
def pedestal_fan(s):
    s.param("speed", "slider", "Speed", 0, 3, 0, "0 = off, 1 to 3 (the asset has no switch part)")
    s.param("oscillate", "toggle", "Oscillate", 0, 1, 0, "sweeps from side to side while the fan runs")
    s.motor("fan", [s.f("blade")], "0 if speed < 0.5 else 500 + 250 * floor(speed + 0.5)", 0.8, 2.5, "speed of the blades", AIR(1250, 58), (1, 34, 1250))
    b = s.f("mid_base")
    s.control(b, "slider", "Turn the head", -45, 45, 0, "aims it, in degrees", b)
    s.state("sweep_s", "s", "time spent sweeping")
    s.law("sweep_s", "ode", "1 if oscillate > 0.5 and fan_rpm > 200 else 0", "the sweep is driven by the fan's own motor")
    s.place(b, f"{b} + 40 * sin(sweep_s * 0.6)", "aimed by hand, plus the sweep", 0.1)
    s.say("Speed runs the blades; Oscillate sweeps the head 40 degrees to each side while they turn.")


@of(r"fixture_fan_ceiling|ventilation_ceilingfan_hvls")
def ceiling_fan(s):
    big = "hvls" in s.asset
    s.param("speed", "slider", "Speed", 0, 3, 0, "0 = off, 1 to 3, as its wall switch")
    s.motor("fan", s.free("propeller|blade"), f"floor(speed + 0.5) * {25 if big else 70}", 2.5 if big else 1.5, 8 if big else 4, "speed of the blades", AIR(75 if big else 210, 50))
    s.say("The wall switch gives three speeds; the blades take several seconds to stop.")


@of(r"climate_heater_electricbox|coolingsystem_radiator_d01|ventilation_exhaustextractor_portable|warehouse_h10m|warehouse_ventilationfan")
def plain_fan(s):
    on = s.power()
    s.motor("fan", s.free("fan|base"), f"1400 if {on} else 0", 0.9, 3, "speed of the blades", AIR(1400, 68), (1, 46, 1400))
    s.say("Power runs the fan; it coasts to a stop when it is cut.")


@of(r"climate_heater_dieseltorpedo")
def torpedo(s):
    on = s.toggle(s.f("button"), "Power", "switches the heater on and off")
    k = s.across(s.free("knob"), 1)
    th = s.f("knob3")
    s.control(th, "slider", "Thermostat", 5, 35, 20, "room temperature wanted, in degrees C (scale estimated)", th)
    s.place(th, f"({th} - 5) * 9", "the knob turns 270 degrees", 0.05)
    s.state("room_c", "degC", "temperature of the room (estimated)", 12)
    s.state("burning", "bool", "the burner is lit")
    s.law("burning", "set", f"0 if not {on} else (1 if room_c < {th} - 0.5 else (0 if room_c > {th} + 0.5 else burning))", "the thermostat lights and stops it, half a degree each side")
    s.law("room_c", "ode", "0.08 * burning - (room_c - 12) / 600", "the burner heats the room, which loses heat")
    s.gauge(s.f("hand"), "burning * 0.6", "fuel pump pressure while it burns", lim=-240)
    s.motor("fan", [], "2800 * burning", 1, 4, "speed of the blower", ("350", 74, 2800))
    s.sounds[-1]["pos"] = "Bodies/" + s.C[th]["j"]["b1"]
    s.say("With the power on, the thermostat lights the burner and the blower until the room reaches the temperature set.")


@of(r"appliance_extractor_a01|appliance_stovehood")
def hood(s):
    k = s.across(s.free("button"), 1)
    s.keys(k[:4], [0, 1, 2, 3], "speed_set", "extraction speed", ["Off", "Speed 1", "Speed 2", "Speed 3"])
    s.toggle(k[4], "Light", "the light over the hob")
    s.motor("fan", [], "0 if speed_set < 0.5 else 800 + 400 * speed_set", 0.8, 2, "speed of the fan inside", AIR(2000, 60))
    s.say("Four interlocked keys: off and three speeds of the fan inside (heard, not seen); the fifth is the light. Which key does what is estimated.")


@of(r"appliance_extractor_aged")
def hood2(s):
    k = s.across(s.free("button"))
    s.keys(k, [0, 1, 2], "speed_set", "extraction speed", ["Off", "Speed 1", "Speed 2"])
    s.motor("fan", [], "0 if speed_set < 0.5 else 900 + 500 * speed_set", 0.8, 2, "speed of the fan inside", AIR(1900, 62))
    s.say("Three interlocked keys: off and two speeds of the fan inside (heard, not seen).")


@of(r"sign_floor_movable")
def floor_dryer(s):
    on = s.toggle(s.f("button"), "Power", "switches the fan under the cone on and off")
    s.motor("fan", [s.f("fan")], f"1500 if {on} else 0", 0.8, 2.5, "speed of the blades", AIR(1500, 58))
    s.say("The fan under the cone dries the floor.")


@of(r"refrigerator_d01")
def fridge(s):
    on = s.toggle(s.f("switch"), "Power", "switches the refrigerator on and off", 1)
    d = s.direct(s.f("door"), "Door")
    s.motor("fan", [s.f("ventilator")], f"1200 if {on} and {d} > -3 else 0", 0.8, 2, "speed of the cold-air fan", AIR(1200, 38))
    s.state("inside_c", "degC", "temperature inside (estimated)", 4)
    s.law("inside_c", "ode", f"(22 - inside_c) * (0.02 if {d} < -3 else 0.0004) - (0.03 if {on} and inside_c > 4 and {d} > -3 else 0)", "warms with the door open or the power off")
    s.say("The fan runs with the power on and stops while the door is open; the inside warms meanwhile.")


@of(r"equipment_airdryer_a01")
def airdryer(s):
    on = s.toggle(s.f("button"), "Power", "switches the blower on and off")
    s.motor("blower", [], f"2800 if {on} else 0", 1, 3, "speed of the blower inside", ("450", 72, 2800))
    s.sounds[-1]["pos"] = "Bodies/" + s.C[s.f("knob1")]["j"]["b1"]
    s.say("Power runs the blower inside (heard, not seen).")


@of(r"servicetool_vacuum_cleaner|misc_speaker|servicetool_extractor_a01|servicetool_dispensing_system_a01|equipment_poweroutlet_autoswitch|equipment_powerstrip")
def switched(s):
    v = "vacuum" in s.asset or "extractor" in s.asset
    c = s.across(s.free("button|switch|powerswitch"))
    on = [s.toggle(x, "Power" if i == 0 else s._lab(x)) for i, x in enumerate(c)]
    if v:
        s.motor("motor", [], f"9000 if {on[0]} else 0", 0.5, 1.5, "speed of the motor inside", ("600", 70, 9000), (2, 52, 9000))
        s.say("Power runs the suction motor inside (heard, not seen).")


# ------------------------------------------------------------------ power tools
def tool(s, trig, outs, rpm, noise=(900, 70), kind="slide", label=None, up=0.15, down=0.9):
    if kind == "trigger":
        e = s.trigger(trig, label or "Trigger", "how far it is pulled, in %: the speed follows")
        s.motor("tool", outs, f"{rpm} * {e}", up, down, "speed of the tool", ("%d" % noise[0], noise[1], rpm), (3 if rpm > 3000 else 12, noise[1] - 6, rpm))
    else:
        e = s.toggle(trig, label or "Switch", "runs the tool")
        s.motor("tool", outs, f"{rpm} if {e} else 0", up, down, "speed of the tool", ("%d" % noise[0], noise[1], rpm), (3 if rpm > 3000 else 12, noise[1] - 6, rpm))
    s.say("The trigger or switch runs the tool, which coasts when it is released.")


@of(r"equipment_buffer_polisher")
def polisher(s):
    tool(s, s.f("button"), [s.f("abrasive")], 2500, (700, 74))


@of(r"powertool_cutting_tool_c01")
def cutter(s):
    tool(s, s.f("button"), [s.f("blade")], 11000, (1200, 78))


@of(r"powertool_cutting_tool_d01")
def circular_saw(s):
    k, t = s.f("triggerlock"), s.f("trigger")
    e = s.trigger(t, "Trigger", "how far it is pulled, in %; it takes the safety lock with it")
    s.control(k, "button", "Safety lock", 0, 1, 0, "must be in for the trigger to work; pulling the trigger presses it", k)
    s.place(k, f"{n(s.C[k]['far'])} * max({k}, step({t} - 2))", "pressed by the thumb before the trigger", 0.03)
    s.motor("tool", [s.f("blade")], f"5200 if {t} > 40 else 0", 0.5, 2.5, "speed of the blade", ("1200", 82, 5200), (3, 74, 5200))
    s.direct(s.f("guard"), "Blade guard")
    s.say("The trigger runs the blade once the safety lock is in; the guard swings back by hand.")


@of(r"powertool_cutting_tool_e01")
def shears(s):
    h, b = s.f("handle"), s.f("blade")
    e = s.trigger(h, "Lever", "how far it is squeezed, in %")
    s.state("strokes_s", "s", "time running")
    s.law("strokes_s", "ode", f"1 if {h} > 30 else 0", "air reaches the blade when the lever is squeezed")
    s.place(b, f"{n(s.C[b]['far'])} * (0.5 - 0.5 * cos(strokes_s * 2 * pi * 8))", "the blade nibbles 8 times a second")
    s.sound("air", "pink", "900", "72", f"{h} > 30", b)
    s.say("Squeezing the lever makes the blade open and close about 8 times a second.")


def recip(s, trig, saw, hz, lab="Trigger"):
    e = s.trigger(trig, lab, "how far it is pulled, in %: the strokes follow")
    s.state("stroke_hz", "Hz", "strokes per second")
    s.law("stroke_hz", "lag", f"{hz} * {e}", "run-up and run-down", True, tau=0.12, tau_off=0.3)
    s.state("stroke_turns", "-", "strokes made")
    s.law("stroke_turns", "ode", "stroke_hz", "integral of the strokes per second", False)
    if saw:
        s.place(saw, f"{n(s.C[saw]['far'])} * (0.5 - 0.5 * cos(stroke_turns * 2 * pi))", "the crank turns the motor's rotation into a stroke")
    s.sound("motor", "saw", "20 + stroke_hz * 2", f"76 + 20 * log10(max(stroke_hz, 0.1) / {hz})", "stroke_hz > 1", saw or trig)
    s.say("The trigger drives the blade back and forth; the strokes per second follow how far it is pulled.")


@of(r"powertool_cutting_tool_f01")
def recip_saw(s):
    recip(s, s.f("button3"), s.f("saw"), 45)
    a, b = s.f("button1"), s.f("button2")
    s.press(a, "Direction / lock, left")
    s.press(b, "Direction / lock, right")


@of(r"tool_power_surgical_c01")
def surgical_saw(s):
    recip(s, s.f("button1"), s.f("drillbit"), 12)
    for x, l in (("button2", "Mode, left"), ("button3", "Mode, right"), ("button4", "Battery release, left"), ("button5", "Battery release, right")):
        s.press(s.f(x), l)


@of(r"powertool_saw_bodyair|powertool_saw_reciprocating")
def air_saw(s):
    recip(s, s.free("trigger|lever")[0], None, 150, "Lever")
    s.notes.append("the blade is part of the body in the asset: its stroke is heard and computed, not seen")


@of(r"powertool_drill_a01|powertool_drill_b01")
def drill(s):
    a = s.asset.endswith("a01")
    t = s.f("button2" if a else "button1")
    e = s.trigger(t, "Trigger", "how far it is pulled, in %: the speed follows")
    g = s.f("selector")
    s.control(g, "toggle", "Gear", 0, 1, 0, "off = 1 (slow, strong), on = 2 (fast)", g)
    s.place(g, f"{n(s.C[g]['lo'])} + {n(s.C[g]['hi'] - s.C[g]['lo'])} * {g}", "two positions", 0.04)
    rev = "1"
    if a:
        d = s.f("button1")
        s.control(d, "slider", "Direction", -1, 1, 1, "-1 = backwards, 0 = locked, 1 = forwards", d)
        s.place(d, f"{n(s.C[d]['hi'])} * floor({d} + 0.5)", "three positions", 0.03)
        rev = f"floor({d} + 0.5)"
    else:
        s.press(s.f("button2"), "Battery release")
    s.motor("tool", [s.f("chuck")], f"{e} * (500 + 1300 * {g}) * {rev}", 0.15, 0.25, "speed of the chuck")
    s.sound("motor", "saw", "60 + abs(tool_rpm) * 0.35", "66 + 20 * log10(max(abs(tool_rpm), 1) / 500)", "abs(tool_rpm) > 20", s.free("jaws")[0] if s.free("jaws") else t)
    if s.free("jaws"):
        j = s.f("jaws")
        s.control(j, "slider", "Tighten the jaws", 0, 360, 0, "turns the jaws in the chuck, in degrees", j)
        s.place(j, j, "by hand", 0, False)
    s.say("The trigger sets the speed, the selector the gear" + (" and the button through the grip the direction (locked in the middle)." if a else "."))


@of(r"powertool_grinder_a01")
def grinder(s):
    tool(s, s.f("trigger"), [s.f("disc")], 9000, (1000, 82), "trigger", up=0.4, down=2)
    s.press(s.f("bigbutton"), "Battery release")
    s.press(s.f("button"), "Spindle lock")
    s.toggle(s.f("switch"), "Lock-on")
    s.direct(s.f("cap"), "Guard lever")


@of(r"powertool_grinder_b01")
def grinder2(s):
    tool(s, s.f("button"), [s.f("disk")], 9000, (1000, 82), label="Paddle switch", up=0.4, down=2)


@of(r"powertool_heatgun")
def heatgun(s):
    t = s.f("button")
    e = s.trigger(t, "Trigger", "how far it is pulled, in %")
    s.state("air_c", "degC", "temperature of the air at the nozzle", 20)
    s.law("air_c", "lag", f"20 + 480 * step({t} - 30)", "the element heats in seconds and cools with the fan off", True, tau=3, tau_off=8)
    s.motor("fan", [], f"15000 * {e}", 0.3, 0.8, "speed of the fan inside", ("900", 70, 15000), (1, 52, 15000))
    s.sounds[-1]["pos"] = s.sounds[-2]["pos"] = "Bodies/" + s.C[t]["j"]["b1"]
    s.say("The trigger runs the fan inside and heats the air to some 500 degrees C (air_c).")


@of(r"handtool_air_ratchet_[ab]01")
def air_ratchet(s):
    t = s.free("body|button")[0]
    s.C[t]["base"] = "trigger"
    tool(s, t, [s.f("bit")], 160, (1100, 74), "trigger", "Lever")


@of(r"handtool_air_ratchet_c01")
def air_ratchet_c(s):
    s.param("trigger", "slider", "Trigger", 0, 100, 0, "how far it is pulled, in % (the asset has no trigger part)")
    s.motor("tool", [s.f("drive")], "160 * trigger / 100", 0.1, 0.2, "speed of the drive", ("1100", 74, 160))
    s.say("The trigger lets air in and turns the drive.")


@of(r"tool_power_surgical_b01")
def surgical_drill(s):
    t, r = s.f("button1"), s.f("button2")
    a, b = s.trigger(t, "Trigger, forwards"), s.trigger(r, "Trigger, backwards")
    s.motor("tool", [s.f("drillbit"), s.f("cylinder2")], f"1200 * ({a} - {b})", 0.1, 0.15, "speed of the bit")
    s.sound("motor", "saw", "80 + abs(tool_rpm) * 0.3", "58 + 20 * log10(max(abs(tool_rpm), 1) / 1200)", "abs(tool_rpm) > 20", s.f("button3"))
    s.press(s.f("button3"), "Battery release")
    s.trigger(s.f("handle"), "Pin clamp lever", "how far it is squeezed, in %")
    s.direct(s.f("cylinder1"), "Mode ring")
    s.say("Upper trigger forwards, lower trigger backwards; both together cancel out.")


@of(r"instrument_hand_drill")
def hand_drill(s):
    s.param("crank", "slider", "Crank speed", -120, 120, 0, "turns of the crank per minute; negative = backwards")
    s.motor("crank", [s.f("handdrill"), (s.f("body"), 4)], "crank", 0.2, 0.2, "speed of the crank")
    s.say("The crank wheel drives the chuck through the bevel gear, 4 turns for each of its own (estimated).")


# ------------------------------------------------------------------ engines and drivelines
@of(r"airsystem_compressor|enginecomponent_oil_pump|enginecomponent_water_pump|enginecomponent_cylinder_head|enginecomponent_belt_tensioner|steeringsystem_power_steering_pump|enginecomponent_supercharger_a01|testingtool_brake_dynamometer|brakesystem_brakes_assembly|drivetrain_front_axle")
def driven(s):
    outs = s.free("driveshaft|pulley|gear|rotor|body|tensioner|wheel|frontgear|caliper")
    s.speed(outs, "Shaft speed", 1500 if "axle" in s.asset or "brakes" in s.asset else 3000, "speed at which the engine or motor it belongs to drives it, rpm", down=2)


@of(r"enginecomponent_supercharger_b01")
def supercharger(s):
    s.speed([s.f("pulley"), (s.f("turbine"), 4.0)], "Pulley speed", 6000, "speed at which the belt drives the pulley, rpm")
    s.say("The gears inside turn the impeller 4 times for each turn of the pulley (estimated).")


@of(r"enginecomponent_turbocompressor")
def turbo(s):
    s.speed(s.free("turbine"), "Exhaust flow", 100000, "speed the exhaust gas gives the shaft, rpm", up=0.8, down=3)
    s.sound("whistle", "sine", "min(200 + shaft_rpm / 12, 9000)", "60 + 40 * log10(max(shaft_rpm, 1) / 100000)", "shaft_rpm > 6000", None)
    s.say("Both wheels are on the same shaft: the exhaust drives the turbine and the compressor turns with it.")


@of(r"drivetrain_differential_b01")
def differential(s):
    s.param("speed", "slider", "Input speed", 0, 3000, 0, "speed of the driveshaft, rpm")
    s.param("steer", "slider", "Curve", -100, 100, 0, "how tight the curve is, in %: one side turns faster, the other slower")
    s.motor("input", [s.f("flange3")], "speed", 0.4, 1.5, "speed of the input flange")
    s.motor("left", [s.f("flange1")], "input_rpm / 3.7 * (1 + steer / 200)", 0.05, 0.05, "speed of the first output")
    s.motor("right", [s.f("flange2")], "input_rpm / 3.7 * (1 - steer / 200)", 0.05, 0.05, "speed of the second output")
    s.say("The input turns both outputs through a 3.7 : 1 final drive (estimated); in a curve one gains what the other loses.")


@of(r"drivetrain_transfer_case_a01")
def transfer(s):
    s.speed([s.f("pivot1"), s.f("gear")], "Input speed", 3000, "speed of the gearbox output that drives it, rpm")
    s.done[s.f("pivot2")] = "shaft_angle"                  # carried by the gear it is fixed to
    s.say("Input, gear and outputs turn together (high range, 1 : 1).")


@of(r"drivetrain_transmission_auto")
def auto_box(s):
    s.speed([s.f("shaft")], "Input speed", 3000, "speed of the torque converter, rpm")


@of(r"drivetrain_transmission_manual")
def gearbox(s):
    s.param("speed", "slider", "Engine speed", 0, 4000, 0, "speed of the input shaft, rpm")
    s.param("gear", "slider", "Gear", 0, 5, 0, "0 = neutral, 1 to 5")
    s.motor("input", [s.f("inputshaft")], "speed", 0.4, 1.5, "speed of the input shaft")
    s.motor("lay", [(s.f("idlegear"), -1)], "input_rpm * 0.7", 0.05, 0.05, "speed of the layshaft")
    s.motor("output", [s.f("outputshaft")], "input_rpm * (0 if gear < 0.5 else (1 / 3.8 if gear < 1.5 else (1 / 2.1 if gear < 2.5 else (1 / 1.35 if gear < 3.5 else (1 if gear < 4.5 else 1 / 0.8)))))",
            0.25, 1.2, "speed of the output shaft")
    s.say("The input always turns the layshaft, the other way round; the output turns only with a gear engaged: 3.8, 2.1, 1.35, 1 and 0.8 : 1 (typical ratios).")


@of(r"electricalsystem_starter")
def starter(s):
    s.param("crank", "button", "Ignition key", 0, 1, 0, "hold it: the starter spins while it is held")
    s.motor("starter", s.free("gear|piniongear|ring|pivot|part"), "2200 if crank > 0.5 else 0", 0.12, 0.35, "speed of the pinion", ("700", 66, 2200), (9, 64, 2200))
    s.say("The pinion spins while the key is held.")


@of(r"engineassembly_v8")
def v8(s):
    g = s.free("gear")
    big = max(g, key=lambda c: s.C[c]["j"]["r"])
    crank = min(g, key=lambda c: s.pos(c)[2])
    r0 = s.wheel_radius(s.C[crank]["j"])
    s.param("engine", "toggle", "Ignition", 0, 1, 0, "starts and stops the engine")
    s.param("throttle", "slider", "Throttle", 0, 100, 0, "in %")
    outs = [(c, max(0.3, min(6, r0 / s.wheel_radius(s.C[c]["j"])))) for c in g]
    s.motor("engine", outs, "750 + 55 * throttle if engine > 0.5 else 0", 0.35, 0.6, "speed of the crankshaft")
    s.sound("exhaust", "saw", "max(engine_rpm, 60) / 15", "72 + 22 * log10(max(engine_rpm, 60) / 750)", "engine_rpm > 250", crank, partials=[[0.5, -4], [2, -8]])
    s.say("The belt turns every pulley at the speed its size gives: the smaller, the faster. 750 rpm idling, 6,250 at full throttle.")


@of(r"steeringsystem_steering_gearbox")
def steering_box(s):
    i, o = s.f("frontgear"), s.f("sidegear")
    s.control(i, "slider", "Steering column", -540, 540, 0, "turns the input shaft, in degrees: a turn and a half each way", i)
    s.place(i, i, "turned by the column", 0, False)
    s.place(o, f"{i} / 14", "the worm gear reduces it 14 to 1")
    s.say("The output shaft that moves the wheels turns one degree for every 14 of the column (typical ratio).")


# ------------------------------------------------------------------ clocks and timers
@of(r"decor_wallclock")
def clock(s):
    hh, mm = s.free("hours|hoursarrow|hourhand")[0], s.free("minutes|minutesarrow|minutehand")[0]
    ss = (s.free("seconds|secondsarrow") or [None])[0]
    s.param("set_time", "slider", "Set the time", 0, 12, 10.15, "hour shown, 0 to 12 with decimals (10.5 = half past ten)")
    s.param("running", "toggle", "Running", 0, 1, 1, "the clock goes; off = stopped")
    s.state("elapsed_s", "s", "time run since it was set")
    s.law("elapsed_s", "ode", "running", "one second per second", False)
    s.state("clock_s", "s", "time shown, in seconds from 12", 0)
    s.law("clock_s", "set", "(set_time * 3600 + elapsed_s) % 43200", "the time set plus the time run", False)

    def hand(c, expr, what):
        j = s.C[c]["j"]
        a0 = math.degrees(math.atan2(j["tip"][1], j["tip"][2]))     # where the asset left the hand, clockwise from 12
        sg = -1 if j["ax"][0] > 0 else 1
        s.place(c, f"{sg} * ({expr} - {n(a0)})", what, 0, False)
    hand(hh, "clock_s / 120", "one turn in twelve hours")
    hand(mm, "clock_s / 10", "one turn an hour")
    if ss:
        hand(ss, "floor(clock_s) * 6", "one step a second")
    p = (s.free("pendolum") or [None])[0]
    if p:
        L = s.C[p]["j"]["r"] * 0.75
        T = 2 * math.pi * math.sqrt(L / 9.81)
        s.state("swing", "-", "how wide the pendulum swings, 0 to 1", 1)
        s.law("swing", "lag", "running", "it dies away when stopped", True, tau=1, tau_off=4)
        s.place(p, f"swing * 8 * sin(2 * pi * t / {n(T)})", f"a pendulum of its length swings every {T:.2f} s")
    s.sound("tick", "triangle", "2600", "38", "(clock_s % 1) < 0.08 and swing > 0.5" if p else "(clock_s % 1) < 0.08", mm, {"a": 0.001, "d": 0.03, "s": 0, "r": 0.01})
    s.say("The hands are geared together and keep real time from the hour set" + ("; the pendulum swings while it runs." if p else "."))


@of(r"utensil_kitchentimer")
def ktimer(s):
    c = s.f("switch")
    s.control(c, "slider", "Minutes", 0, 60, 0, "turn it to the minutes wanted: it counts down and rings at zero", c)
    s.state("set_before", "min", "memory of the dial")
    s.state("left_min", "min", "minutes left")
    s.state("ring_s", "s", "bell time left")
    s.law("ring_s", "set", f"4 if left_min > 0 and left_min - dt / 60 <= 0 and {c} == set_before else max(0, ring_s - dt)", "the bell rings for about 4 s on reaching zero")
    s.law("left_min", "set", f"{c} if abs({c} - set_before) > 0.0001 else max(0, left_min - dt / 60)", "the clockwork runs down in real time")
    s.law("set_before", "set", c, "bookkeeping", False)
    s.place(c, f"{'' if s.C[c]['j']['ax'][0] > 0 else '-'}left_min * 6", "six degrees a minute: the dial shows what is left")
    s.sound("ticking", "triangle", "3200", "34", "left_min > 0 and (left_min * 240) % 1 < 0.3", c, {"a": 0.001, "d": 0.02, "s": 0, "r": 0.01})
    s.sound("bell", "sine", "2350", "72", "ring_s > 0 and (ring_s * 14) % 1 < 0.6", c, {"a": 0.001, "d": 0.05, "s": 0.4, "r": 0.05}, [[2.76, -6], [5.4, -12]])
    s.say("Turned to a number of minutes, the dial goes back to zero in real time and the bell rings.")


@of(r"appliance_dishdryer")
def dishdryer(s):
    k = s.f("knob")
    s.control(k, "slider", "Timer", 0, 60, 0, "minutes of hot air", k)
    s.state("set_before", "min", "memory of the dial")
    s.state("left_min", "min", "minutes left")
    s.law("left_min", "set", f"{k} if abs({k} - set_before) > 0.0001 else max(0, left_min - dt / 60)", "it runs down in real time")
    s.law("set_before", "set", k, "bookkeeping", False)
    s.place(k, "left_min * 4.5", "270 degrees for the hour")
    s.motor("fan", [], "1300 if left_min > 0 else 0", 0.6, 1.5, "speed of the fan inside", AIR(1300, 48))
    s.direct(s.f("topcovercap"), "Lid")
    s.direct(s.f("drawer"), "Drip tray")
    s.say("The timer blows hot air for the minutes set and turns itself off.")


# ------------------------------------------------------------------ kitchen
@of(r"kitchenware_kettle_|appliance_kettle_electric")
def kettle(s):
    sw, bt, lid = (s.free("switch") or [None])[0], (s.free("button") or [None])[0], (s.free("lid") or [None])[0]
    if s.asset == "appliance_kettle_electric_a01":
        sw, bt = s.f("button2"), s.f("button1")
    if s.asset == "kitchenware_kettle_y01":
        pass
    if sw:
        s.state("sw_before", "-", "memory of the switch")
        s.state("heating", "bool", "the element is on")
        s.state("water_c", "degC", "temperature of the water (one litre)", 20)
        s.control(sw, "toggle", "Switch", 0, 1, 0, "switches it on; it goes off by itself when the water boils (switch off and on to boil again)", sw)
        s.law("heating", "set", f"0 if {sw} < 0.5 or water_c >= 99.9 else (1 if sw_before < 0.5 else heating)", "on by hand, off by hand or by the steam thermostat")
        s.law("sw_before", "set", sw, "bookkeeping", False)
        s.law("water_c", "set", "min(100, water_c + (0.5 * heating - (water_c - 20) / 1800) * dt)", "2.1 kW into a litre: about half a degree a second; it cools in half an hour or so")
        e = s.C[sw]
        a, b = (0, e["far"]) if e["one"] else (e["lo"], e["hi"])
        s.place(sw, f"{n(a)} + {n(b - a)} * heating", "it clicks back when the water boils", 0.03)
        s.sound("boil", "pink", "300", "36 + 0.24 * water_c", "heating > 0.5 and water_c > 45", sw, {"a": 0.5, "d": 0.1, "s": 1, "r": 0.25})
        s.say("The switch heats the water (about 2 min 40 s for a litre) and clicks off by itself when it boils.")
    if bt and lid:
        s.press(bt, "Lid button", "press it: the lid springs open")
        s.state("lid_before", "deg", "memory of the lid control")
        s.state("lid_open", "bool", "sprung open")
        s.law("lid_open", "set", f"1 if {bt} > 0.5 else (0 if abs({lid} - lid_before) > 0.01 else lid_open)", "opened by the button, closed by hand")
        s.law("lid_before", "set", lid, "bookkeeping", False)
        s.opened_by(lid, "lid_open", 0.12)
        s.say("The button springs the lid open; it is closed by hand (move the lid control).")
    elif bt:
        s.press(bt, "Button")
    if s.free("spout"):
        s.direct(s.free("spout")[0], "Spout cap")


@of(r"appliance_toaster")
def toaster(s):
    k = s.f("switch")
    s.control(k, "slider", "Browning", 1, 6, 3, "how brown, 1 to 6", k)
    s.place(k, f"-130 + 52 * ({k} - 1)", "the dial turns 260 degrees", 0.05)
    li = s.f("lift")
    b1 = s.f("button1")
    s.press(b1, "Cancel", "stops it and the toast pops up")
    if s.free("button2"):
        s.done[s.f("button2")] = k + "_pos"                 # the pointer on the dial, carried by it
    s.control(li, "button", "Push the lever down", 0, 1, 0, "lowers the toast and starts toasting", li)
    s.state("toast_s", "s", "seconds of toasting left")
    s.law("toast_s", "set", f"0 if {b1} > 0.5 else (30 + 25 * {k} if {li} > 0.5 else max(0, toast_s - dt))", "55 to 180 s, by the dial")
    s.place(li, f"{n(s.C[li]['far'])} * (1 if toast_s > 0 else 0)", "held down by the magnet until the time is up", 0.06)
    s.direct(s.f("tray"), "Crumb tray")
    s.sound("pop", "noise", "900", "62", f"toast_s <= 0 and {li}_pos < -20", li, {"a": 0.002, "d": 0.08, "s": 0, "r": 0.02})
    s.say("Pushing the lever lowers the toast; it pops up when the time of the dial is over, or with Cancel.")


@of(r"appliance_microwave")
def microwave(s):
    d = s.direct(s.f("door"), "Door")
    s.param("minutes", "slider", "Minutes", 0, 30, 0, "cooking time (the asset has no key parts)")
    s.state("set_before", "min", "memory of the time set")
    s.state("left_min", "min", "minutes left")
    s.law("left_min", "set", f"minutes if abs(minutes - set_before) > 0.0001 else (left_min if {d} < -2 else max(0, left_min - dt / 60))", "it counts down with the door closed and waits with it open")
    s.law("set_before", "set", "minutes", "bookkeeping", False)
    s.motor("table", [s.f("ring")], f"5 if left_min > 0 and {d} > -2 else 0", 0.3, 0.3, "speed of the turntable")
    s.sound("fan", "pink", "300", "50", "table_rpm > 1", None)
    s.say("The turntable runs for the minutes set; opening the door stops it, closing it goes on.")


@of(r"appliance_dishwasher")
def dishwasher(s):
    d = s.f("frontdoor")
    tr = s.across(s.free("trolley"), 2)
    far = {t: s.C[t]["hi"] for t in tr}
    s.control(d, "hinge", "Door", 0, 90, 0, "opens it, in degrees; pulling a rack also does", d)
    for i, t in enumerate(tr):
        s.control(t, "slider", ["Cutlery tray", "Upper rack", "Lower rack"][i], 0, far[t], 0, "pulls it out, in mm; the door opens first", t)
        s.place(t, t, "pulled out by hand", 0.05, False)
    s.place(d, f"max({d}, 90 * min(1, max({', '.join(tr)}) / 30))", "opened by hand or before a rack comes out", 0.15)
    s.say("The racks come out only through the open door: pulling one opens it.")


@of(r"appliance_refrigerator_twodoor")
def fridge2(s):
    l, r = s.f("ldoor"), s.f("rdoor")
    sh = {l: [], r: []}
    for c in s.free("shelf.*"):
        sh[l if abs(s.pos(c)[1] - s.pos(l)[1]) < abs(s.pos(c)[1] - s.pos(r)[1]) else r].append(c)
    for d, w in ((l, "Left"), (r, "Right")):
        for i, c in enumerate(s.across(sh[d], 2)):
            s.control(c, "slider", f"{w} shelf {i + 1}", 0, s.C[c]["hi"], 0, "pulls it out, in mm; its door opens first", c)
            s.place(c, c, "pulled out by hand", 0.05, False)
        s.control(d, "hinge", f"{w} door", 0, abs(s.C[d]["far"]), 0, "opens it, in degrees; pulling one of its shelves also does", d)
        m = "max(" + ", ".join(sh[d] + ["0"]) + ")"
        s.place(d, f"{'-' if s.C[d]['far'] < 0 else ''}max({d}, 100 * min(1, {m} / 30))", "opened by hand or before a shelf comes out", 0.15)
    s.say("Each shelf comes out through its own door: pulling one opens it.")


@of(r"appliance_scale_vintage")
def scale(s):
    s.param("load", "slider", "Weight on the pan", 0, 10, 0, "kg (range estimated)")
    p, a = s.f("basetop"), s.f("arrow")
    s.place(p, f"{n(s.C[p]['far'])} * load / 10", "the spring gives way in proportion to the weight", 0.12)
    s.place(a, f"{'-' if s.C[a]['j']['ax'][0] > 0 else ''}load * 33", "the rack turns the needle", 0.18)
    s.say("The pan sinks and the needle turns in proportion to the weight.")


@of(r"cleaning_soapdispenser|cleaning_windowspray|consumable_(spray|additive)|device_otoscope")
def pump(s):
    spray = "soap" not in s.asset
    c = s.free("pusher|.*push|nozzle|button")[0]
    s.press(c, "Trigger" if "window" in s.asset else ("Button" if "otoscope" in s.asset else "Pump" if not spray else "Nozzle"), "press it" + ("" if "otoscope" in s.asset else ": a dose comes out"), 0.06)
    if s.free("spray"):
        s.follow(s.free("spray")[0], f"min(abs({c}_pos) / {n(abs(s.C[c]['far']))}, 1)", "the trigger pushes the piston", 0.03)
    if "otoscope" in s.asset:
        return
    s.state("was_pressed", "bool", "memory of the pump")
    s.state("doses", "-", "doses given")
    s.law("doses", "set", f"doses + (1 if {c} > 0.5 and was_pressed < 0.5 else 0)", "one a stroke", False)
    s.law("was_pressed", "set", c, "bookkeeping", False)
    s.sound("spray", "noise" if spray else "pink", "2500" if spray else "500", "56" if spray else "40", f"{c} > 0.5", c)
    s.say("Each press gives a dose (counted in doses) and it springs back.")


@of(r"utensil_gaslighter")
def lighter(s):
    c = s.f("switch")
    s.press(c, "Trigger", "press it: gas and spark")
    s.sound("spark", "noise", "3000", "58", f"{c} > 0.5", c, {"a": 0.001, "d": 0.03, "s": 0, "r": 0.01})


# ------------------------------------------------------------------ water
def flow(s, expr, desc, part=None, lpm=9):
    s.state("flow_lpm", "L/min", "water flowing")
    s.law("flow_lpm", "lag", f"{lpm} * min(max({expr}, 0), 1)", desc, True, tau=0.1)
    s.sound("water", "pink", "900", "52 + 20 * log10(max(flow_lpm, 0.01) / 9)", "flow_lpm > 0.3", part)


@of(r"fixture_faucet_brass")
def mixer2(s):
    h, c = s.f("handlehot"), s.f("handlecold")
    s.direct(h, "Hot tap")
    s.direct(c, "Cold tap")
    s.direct(s.f("spout"), "Turn the spout")
    flow(s, f"({h} + {c}) / 180", "in proportion to how far each tap is open", h, 12)
    s.state("water_c", "degC", "temperature at the spout", 15)
    s.law("water_c", "lag", f"(60 * {h} + 15 * {c}) / max({h} + {c}, 0.1) if {h} + {c} > 1 else 15", "hot at 60 and cold at 15, mixed", True, tau=0.6)
    s.say("Each tap adds its water: flow and temperature follow both (flow_lpm, water_c). The water itself is heard, not seen.")


@of(r"fauset_bathroom|fixture_faucet_singlelever|fixture_faucet_stainless|fixture_faucet_vintage|sanitary_sink")
def mixer(s):
    c = s.free("lever|handle|selector|faucethandle")[0]
    e = s.C[c]
    d = s.direct(c, "Tap lever" if "sink" not in s.asset else "Tap")
    if s.free("spout|tube"):
        s.direct(s.free("spout|tube")[0], "Turn the spout")
    if s.asset == "fixture_faucet_singlelever_a01":
        s.direct(s.f("body2"), "Drain rod")
    flow(s, f"abs({d}) / {n(abs(e['far']) if e['one'] else max(abs(e['lo']), abs(e['hi'])))}", "in proportion to how far it is moved", c)
    if s.free("sinkcap"):
        p = s.direct(s.f("sinkcap"), "Plug")
        s.state("water_l", "L", "water in the basin", 0, 0, 8)
        s.law("water_l", "ode", f"flow_lpm / 60 - (0.25 if abs({p}) < 5 and water_l > 0 else 0)", "fills with the tap; empties unless the plug is down")
        s.say("The tap fills the basin when the plug is down (water_l, up to 8 L); raised, it empties. The water is heard, not seen.")
    else:
        s.say("The water follows the lever (flow_lpm); it is heard, not seen.")
    if s.free("button"):
        s.toggle(s.free("button")[0], "Spray", "jet or spray")


@of(r"water_cooler")
def cooler(s):
    b = s.across(s.free("button"), 0)
    a = [s.press(c, x, "hold the glass against it: water while it is held") for c, x in zip(b, ("Cold water", "Hot water"))]
    flow(s, f"(1 if {a[0]} or {a[1]} else 0)", "while a tap is held", b[0], 2)
    s.state("bottle_l", "L", "water left in the bottle", 18.9, 0)
    s.law("bottle_l", "ode", "-flow_lpm / 60", "what has been drawn", False)
    s.say("Each tap gives water while it is held (2 L/min) and the bottle goes down (bottle_l). Which one is hot is estimated.")


@of(r"sanitary_toilet")
def toilet(s):
    lid, seat, b = s.f("toiletlid"), s.f("toiletseat"), s.f("button")
    s.press(b, "Flush", "press it")
    s.control(seat, "hinge", "Seat", 0, 90, 0, "raises it, in degrees; the lid goes up with it", seat)
    s.place(seat, f"-{seat}", "raised by hand", 0.05, False)
    s.control(lid, "hinge", "Lid", 0, 90, 0, "raises it, in degrees", lid)
    s.place(lid, f"-max({lid}, {seat})", "raised by hand or by the seat under it", 0.05, False)
    s.toggle(s.f("stopvalvehandle"), "Stop valve", "closes the water supply")
    flush(s, b)
    s.say("Flush empties about 6 litres in 5 seconds (heard); the seat cannot go up without the lid.")


def flush(s, b):
    s.state("flush_s", "s", "seconds of water left")
    s.law("flush_s", "set", f"5 if {b} > 0.5 else max(0, flush_s - dt)", "the valve closes by itself after about 5 s")
    s.sound("water", "pink", "600", "66 + 3 * (flush_s - 5)", "flush_s > 0", b, {"a": 0.15, "d": 0.1, "s": 1, "r": 0.2})


@of(r"sanitary_urinal")
def urinal(s):
    b = s.f("button")
    s.press(b, "Flush", "press it: the water runs for some seconds")
    flush(s, b)
    s.say("The valve lets water run for about 5 seconds (heard) and closes by itself.")


@of(r"safety_eyewashstation_combo")
def eyewash(s):
    h, a, b = s.f("handle"), s.f("handlesmall"), s.f("handlebig")
    d = s.direct(h, "Eyewash lever")
    for x in s.free("lid"):
        s.follow(x, f"min(1, abs({d}) / 40)", "the water pushes the dust caps open", 0.12, 110 if s.C[x]["far"] > 0 else -110)
    s.control(a, "slider", "Shower pull rod", 0, 100, 0, "pull it down, in %", a)
    sg = s.down(b) if s.C[b]["j"] else 1
    s.place(a, f"{n(25 * s.down(a))} * {a} / 100", "the valve lever goes down with the rod", 0.06)
    s.place(b, f"{n(-25 * s.down(a))} * {a} / 100", "the rod hangs straight from the lever", 0.06)
    flow(s, f"max(abs({d}) / 90 * 0.15, {a} / 100)", "about 11 L/min for the eyes and 76 for the shower", h, 76)
    s.say("The lever opens the eyewash and the water lifts the caps; the rod opens the shower. The water is heard, not seen.")


@of(r"tools_fireextinguisher|fireprotection_suppression")
def extinguisher(s):
    h, p = s.f("handle"), s.f("pin")
    s.control(p, "slider", "Safety pin", 0, abs(s.C[p]["far"]), 0, "pull it out, in mm: the lever is locked while it is in", p)
    s.place(p, p if s.C[p]["far"] > 0 else f"-{p}", "pulled out by hand", 0, False)
    s.control(h, "slider", "Lever", 0, 100, 0, "squeeze it, in %: it discharges once the pin is out", h)
    s.place(h, f"{n(s.C[h]['far'])} * {h} / 100 * (1 if {p} > 5 else 0.06)", "locked by the pin", 0.05)
    s.state("charge", "%", "agent left", 100, 0)
    s.state("discharging", "bool", "agent coming out")
    s.law("discharging", "set", f"1 if {h} > 40 and {p} > 5 and charge > 0 else 0", "lever squeezed, pin out and some agent left")
    s.law("charge", "ode", "-100 / 14 * discharging", "it lasts about 14 seconds")
    s.sound("jet", "noise", "1800", "78 + 0.1 * charge", "discharging > 0.5", h)
    if s.free("arrow"):
        s.gauge(s.f("arrow"), "(100 - charge) / 100", "the pressure falls with the charge")
    s.say("The lever is locked until the pin is pulled; then it empties in about 14 seconds (heard; charge shows what is left).")


# ------------------------------------------------------------------ workshop
@of(r"equipment_aircompressor")
def compressor(s):
    a = s.asset.endswith("a01")
    sw = s.toggle(s.f("button" if a else "switch"), "Power", "the pressure switch then starts and stops the motor by itself")
    s.state("tank_bar", "bar", "pressure in the tank", 0, 0, 10)
    s.state("motor_on", "bool", "the motor is running")
    s.param("air_use", "slider", "Air used", 0, 100, 0, "how much air the tools are taking, in %")
    s.law("motor_on", "set", f"0 if not {sw} else (1 if tank_bar < 6 else (0 if tank_bar >= 8 else motor_on))", "pressure switch: on below 6 bar, off at 8")
    out = f"air_use / 100 * 0.12"
    if a:
        v = s.f("handle")
        s.direct(v, "Outlet valve")
        out += f" + abs({v}) / 90 * 0.4"
    s.law("tank_bar", "ode", f"0.16 * motor_on - (({out}) * min(tank_bar, 4) / 4)", "fills in about 50 s; empties with the use")
    if a:
        outs = [s.f("wheel"), (s.f("gear"), 78 / 226), s.f("fan")]
    else:
        outs = [s.f("enginerotor"), (s.f("flywheel"), 0.35)]
    s.motor("motor", outs, "1450 * motor_on", 0.4, 1, "speed of the motor", ("240", 76, 1450), (2, 70, 1450))
    g = s.free("arrow.*")
    s.gauge(g[0], "tank_bar / 10", "tank gauge")
    if a:
        k = s.f("knob")
        s.control(k, "slider", "Regulator", 0, 10, 4, "outlet pressure, in bar", k)
        s.place(k, f"{k} * 60", "screwed in for more pressure", 0.05)
        s.gauge(g[1], f"min(tank_bar, {k}) / 10", "outlet gauge: never above the tank")
    else:
        s.gauge(g[1], "min(tank_bar, 5) / 10", "outlet gauge, regulated to 5 bar")
    s.say("With the power on, the motor runs until the tank reaches 8 bar and starts again below 6; the belt turns the flywheel slower than the motor and both gauges follow.")


@of(r"equipment_bench_vise_a01")
def vise(s):
    s.screw(s.f("slidingjaw"), s.f("screw"), 6, "Jaw", "moves the sliding jaw, in mm; the screw turns with it")
    s.direct(s.f("handle"), "Slide the bar")
    s.direct(s.f("stationaryjaw"), "Turn the vise on its base")


@of(r"equipment_bench_vise_heavy")
def vise2(s):
    s.screw(s.f("press"), s.f("driver"), 6, "Jaw", "moves the jaw, in mm; the screw turns with it")
    s.direct(s.f("handle"), "Slide the bar")


@of(r"equipment_machine_vise")
def vise3(s):
    s.screw(s.f("clamp"), s.f("head"), 6, "Jaw", "moves the jaw, in mm; the screw turns with it")
    s.direct(s.f("shaft"), "Slide the bar")


@of(r"handtool_wrench_(adjustable|spud)")
def adj(s):
    s.screw(s.f("jaw"), s.f("knurl"), 4, "Jaw", "moves the jaw, in mm; the knurled wheel turns with it")


@of(r"handtool_wrench_monkey")
def monkey(s):
    s.screw(s.f("head"), s.f("lock"), 5, "Jaw", "moves the jaw, in mm; the nut turns with it")


@of(r"handtool_ratchet|handtool_torque_wrench_b|handtool_wrench_torque")
def ratchet(s):
    d = s.free("drive|screw|gear")[0]
    sw = (s.free("switch|lever|release") or [None])[0]
    s.param("stroke", "slider", "Swing the handle", -30, 30, 0, "back and forth, in degrees: the drive turns one way only")
    s.state("stroke_before", "deg", "memory of the handle")
    s.state("drive_deg", "deg", "angle turned by the drive")
    way = "1"
    if sw:
        s.toggle(sw, "Direction", "tighten or loosen")
        way = f"(-1 if {sw} > 0.5 else 1)"
    s.law("drive_deg", "set", f"drive_deg + {way} * max(0, {way} * (stroke - stroke_before))", "the pawl drives one way and clicks the other")
    s.law("stroke_before", "set", "stroke", "bookkeeping", False)
    s.moves(d, "drive_deg")
    for b in s.free("button"):
        s.press(b, "Socket release")
    s.say("Swinging the handle back and forth turns the drive only one way" + (", the one the lever chooses." if sw else "."))


@of(r"instrument_(artery|bone_forceps)|handtool_pliers_(combination|diagonal|groove|long|hose)|servicetool_pliers|tools_scissors|powertool_cutting_tool_a01|handtool_wrench_pipe|utensil_(eggslicer|garlicpress)")
def one_handle(s):
    for c in s.free():
        far = s.C[c]["far"]
        s.control(c, "hinge", "Open", 0, abs(far), 0, "opens it, in degrees from the modelled position", c)
        s.place(c, c if far > 0 else f"-{c}", "both halves turn on the same rivet", 0, False)


@of(r"utensils_scissors|handtool_pliers_circlip|tools_clamp_extralarge")
def two_handles(s):
    h = s.free(".*hand.*") or s.free("clampjaw|clampJaw|.*jaw.*")
    s.pair(h, "open", "Open" if "clamp" not in s.asset else "Turn the pads", "in % of the travel: both halves together")
    s.say("Both halves open together about the rivet.")


@of(r"handtool_pliers_locking")
def locking(s):
    h, j = s.free("handle|hanlde")[0], s.f("jaw")
    s.param("open", "slider", "Open", 0, 100, 0, "in %: the handle opens and the jaw follows")
    s.follow(h, "open / 100", "opened by hand", 0.05)
    s.follow(j, "open / 100", "the linkage opens the jaw with the handle", 0.05)
    s.say("Handle and jaw are joined by the linkage: they open together.")


@of(r"storage_toolbox_foldout")
def cantilever(s):
    s.pair(s.free("frontcover|backcover"), "open", "Open", "in %: both trays swing out together")
    s.direct(s.f("handle"), "Handle")
    s.say("Both sides swing out together.")


@of(r"ladder_step_aluminium|ladder_step_folding")
def ladder(s):
    m = s.free("sideladder.*|shelf.*|spreaders|rightladder|lholders|step.*|handle")
    fold = "folding" not in s.asset
    s.pair(m, "fold", "Fold it" if fold else "Unfold it", "in %: legs, spreaders and platform move together")
    s.say("Legs, spreaders and platform are linked: they fold together, each over its own travel.")


@of(r"ladder_extention")
def ext_ladder(s):
    f = s.f("sideladder")
    d = s.direct(f, "Raise it", "raises the sliding section, in mm: the rope runs over the pulley")
    p = s.f("rolling_system")
    s.place(p, f"{d} * {n(180 / math.pi / (1000 * s.wheel_radius(s.C[p]['j'])))}", "the rope turns the pulley")
    for c in s.free("lock.*|carabine.*"):
        s.follow(c, f"min(1, abs({d}) / 30) * (0.5 - 0.5 * cos({d} * 2 * pi / 300))", "the rung locks ride over each rung, every 300 mm", 0.03, s.C[c]["hi"])
    s.say("Pulling the rope raises the sliding section: the pulley turns and the locks click over every rung.")


def jack(s, pump, lift, strokes, label="Pump the handle", init=0):
    e = s.C[pump]
    top = e["far"] if e["one"] else e["hi"]
    s.control(pump, "slider", label, 0, 100, 0, "work it down and up: each stroke raises it a little", pump)
    s.place(pump, f"{n(top)} * {pump} / 100", "worked by hand", 0.03)
    rel = "release"
    s.param("release", "toggle", "Release valve", 0, 1, 0, "open it: the oil goes back and it comes down slowly")
    s.state("pump_before", "%", "memory of the handle")
    s.state("raised", "-", "how far it is raised, 0 to 1", init, 0, 1)
    s.law("raised", "set", f"max(0, raised - dt / 4) if release > 0.5 else min(1, raised + max(0, {pump} - pump_before) / {100 * strokes})", f"{strokes} full strokes to the top; it comes down in about 4 s")
    s.law("pump_before", "set", pump, "bookkeeping", False)
    for c in lift:
        s.follow(c, "raised", "lifted by the oil pressure", 0.08)
    s.say(f"Each stroke of the handle pumps oil and raises it; {strokes} strokes reach the top. The release valve lets it down.")


@of(r"vehiclesupport_floor_jack_a01")
def fjack(s):
    jack(s, s.f("handle"), [s.f("part")], 8)


@of(r"vehiclesupport_floor_jack_b01")
def fjack2(s):
    jack(s, s.f("leverpole"), [s.f("hydraulicarm"), s.f("internalspacer"), s.f("externalarms")], 8)
    b = s.f("liftblock")
    s.place(b, f"-{n(s.C[b]['hi'])} * raised * 0.82", "the linkage keeps the saddle level", 0.08)


@of(r"vehiclesupport_jack_bottle")
def bjack(s):
    jack(s, s.f("mechanism"), [s.f("cylinder")], 12)
    s.direct(s.f("screw"), "Extension screw")
    s.press(s.f("button2"), "Overload valve")
    v = s.f("button1")
    s.place(v, "70 * release", "the release screw is turned to let the oil back", 0.05)
    s.direct(s.f("handle"), "Carrying handle")


@of(r"vehiclesupport_hydraulic_rolling_platform_a01")
def platform(s):
    t, a, b, h = s.f("table"), s.f("leg1base"), s.f("leg2base"), s.f("hydraulicspipe")
    jack(s, s.f("footpedal"), [], 10, "Pump the pedal", 1)
    L, h0, drop = 0.625, 0.492, abs(s.C[t]["lo"]) / 1000
    s.place(t, f"-{n(drop * 1000)} * (1 - raised)", "carried by the scissor legs", 0.08)
    fold = f"(asin({n(h0 / L)}) - asin(({n(h0)} - {n(drop)} * (1 - raised)) / {n(L)})) * 180 / pi"
    s.place(a, f"-{fold}", "the legs lie down as the table comes down (their length fixes the angle)", 0.08)
    s.place(b, fold, "the other pair, crossed", 0.08)
    s.place(h, f"0.35 * {fold}", "the ram keeps pointing at the leg it pushes", 0.08)
    for c in s.free("leg._.*wheel"):
        s.moves(c, t + "_pos", "x * 2")
    v = s.f("lever")
    s.place(v, f"{n(s.C[v]['hi'])} * release", "the lever on the handle opens the release valve", 0.05)
    s.say("The scissor legs follow the table. It was modelled raised: open the release valve to lower it, pump to raise it again.")


@of(r"vehiclesupport_hydraulic_rolling_platform_b01")
def stacker(s):
    ch = s.free("chainlink.*")
    p, sp = s.f("loadplatform"), s.f("spindle")
    s.retype[p] = {"type": "prismatic", "axis": [0, 0, 1], "lo": 0.0, "hi": 840.0}
    s.C[p].update(rev=False, lo=0.0, hi=840.0, far=840.0, turns=False, one=True)
    jack(s, s.f("jackpedal"), [p, sp], 12, "Pump the pedal")
    s.moves(s.f("gasliftwheel"), p + "_pos", "x * -0.72")
    v = s.f("valve")
    s.place(v, "90 * release", "opened to let it down", 0.05)
    for side in ("left", "right"):
        s.follow(s.f(side + "brakeshoe"), f"{s.f(side + 'brakepedal')}", "pressed on the wheel by its pedal", 0.05)
    for c in ch + s.free("joint|piston|pedaljoint|jackbutton|guideroller|roller_x"):
        s.done[c] = None
    s.notes.append(f"in the asset the platform hangs from the {len(ch)} links of its chain, each with a joint of its own; here it slides up the mast, twice as far as the ram, and the chain stays as modelled")
    s.say("The chain doubles the ram's travel: the platform rises twice as much.")


@of(r"vehiclesupport_portable_lift")
def plift(s):
    f = s.f("handle")
    s._names[f] = "Forks"
    jack(s, s.f("lever"), [f], 10, "Pump the lever")


@of(r"powertool_welding_station_d01")
def welder(s):
    v = s.f("valve")
    d = s.direct(v, "Gas bottle valve", "opens it, in degrees")
    g = s.across(s.free("arrow"), 1)
    s.gauge(g[1], f"0.7 * min(1, abs({d}) / 60)", "bottle pressure, seen once the valve is open", 0.3)
    s.gauge(g[0], f"0.3 * min(1, abs({d}) / 60)", "regulated pressure", 0.4)
    s.say("Opening the bottle's valve raises both gauges: the bottle and the regulated line. Which is which is estimated.")


@of(r"enginecomponent_cylinder_piston")
def rod(s):
    c = s.free()[0]
    s.direct(c, "Connecting rod")


@of(r"palletjack")
def pallet(s):
    s._names[s.f("handle")] = "Release lever"
    s._names[s.f("handlemain")] = "Handle (pump)"
    s.notes.append("the forks are part of the body in the asset: pumping does not raise them here")


@of(r"servicetool_engine_hoist")
def hoist(s):
    s.direct(s.f("crane"), "Extend the boom")


@of(r"servicetool_engine_stand_b01")
def stand(s):
    h, c = s.f("head"), s.f("handle")
    d = s.direct(h, "Turn the engine")
    s.place(c, f"{d} * 20", "the worm gear: 20 turns of the crank for one of the head")
    s.say("The crank turns the head through a worm gear, 20 to 1 (estimated).")


@of(r"servicetool_spraygun_gravity|paint_supplies_spraygun|servicetool_spraygun_siphon")
def spraygun(s):
    t = s.free("trigger|switch")[0]
    s.control(t, "slider", "Trigger", 0, 100, 0, "squeeze it, in %: first air, then paint", t)
    far = s.inward(t) if s.C[t]["one"] else s.C[t]["hi"]
    s.place(t, f"{n(far)} * {t} / 100", "squeezed by hand", 0.03)
    for p in s.free("pin"):
        s.follow(p, f"max(0, {t} - 25) / 75 * 0.4", "the trigger draws the needle back", 0.03)
    s.sound("air", "noise", "2200", f"58 + 0.1 * {t}_pos * 0", f"abs({t}_pos) > {n(abs(far) * 0.12)}", t)
    s.say("The trigger opens the air first and then draws the needle back to let the paint out.")


@of(r"equipment_paintpumpsystem_compacttripod")
def paintpump(s):
    on = s.toggle(s.f("powerswitch"), "Power", "runs the pump")
    v = s.toggle(s.f("directionswitch"), "Prime / spray", "off = prime (oil goes round), on = spray (pressure builds up)")
    k = s.f("pressuredial")
    s.control(k, "slider", "Pressure", 0, 200, 100, "pressure wanted, in bar (scale estimated)", k)
    s.place(k, f"{k} * 1.35", "270 degrees of dial", 0.05)
    s.state("line_bar", "bar", "pressure in the hose")
    s.law("line_bar", "lag", f"{k} if {on} and {v} else 0", "builds up in a couple of seconds", True, tau=0.9, tau_off=0.4)
    s.motor("motor", [s.f("motorfan")], f"2800 if {on} and (not {v} or line_bar < {k} * 0.97) else 0", 0.2, 0.5, "speed of the motor", ("400", 70, 2800), (2, 62, 2800))
    s.gauge(s.f("presurearrow"), "line_bar / 250", "the gauge", lim=-270)
    s.say("The motor runs until the hose reaches the pressure of the dial and stops; in Prime no pressure builds up.")


@of(r"equipment_paintpumpsystem_mobilecart")
def paintcart(s):
    k, p = s.across(s.free("knob"), 2), s.across(s.free("pointer"), 2)
    for i, (a, b) in enumerate(zip(k, p)):
        s.control(a, "slider", ["Fluid regulator", "Air regulator"][i], 0, 10, 0, "pressure, in bar (scale estimated)", a)
        s.place(a, f"{a} * 60", "screwed in for more pressure", 0.05)
        s.gauge(b, f"{a} / 10", "its gauge", 0.3)
    s.say("Each regulator moves its own gauge.")


@of(r"equipment_parts_washer_cabinet")
def washer(s):
    door = s.f("door")
    d = s.direct(door, "Door")
    s.direct(s.f("arm"), "Basket arm")
    b = sorted(s.free("button"), key=lambda c: (-s.pos(c)[2], s.pos(c)[1]))
    big = [c for c in b if s.C[c]["far"] <= -5]
    go, stop = big[0], big[1]
    s.press(go, "Start", "starts the wash (the door must be closed)")
    s.press(stop, "Stop", "stops it")
    on = s.latch("washing", f"{go} > 0.5 and {d} > -3", f"{stop} > 0.5 or {d} < -3", "wash cycle running")
    s.motor("basket", [s.f("disc")], f"8 if {on} else 0", 0.5, 0.6, "speed of the basket")
    s.sound("spray", "pink", "500", "62", "basket_rpm > 1", None)
    s.say("Start turns the basket under the jets if the door is closed; opening the door or Stop ends it. Which button is which is estimated.")


@of(r"servicetool_ac_recharge_recovery_machine_b01")
def ac_b(s):
    ga = {"lparrow": ("lpvalve", 6, "Low"), "hparrow": ("hpvalve", 18, "High")}
    s.param("charge", "slider", "Refrigerant in the system", 0, 100, 50, "how full the car's circuit is, in %")
    for g, (v, top, w) in ga.items():
        vv, gg = s.f(v), s.f(g)
        s.control(vv, "slider", f"{w}-pressure valve", 0, 90, 0, "opens it, in degrees", vv)
        s.place(vv, vv, "opened by hand", 0, False)
        e = s.C[gg]
        s.place(gg, f"{n(e['hi'])} - {n(e['hi'] - e['lo'])} * {vv} / 90 * charge / 100", "the gauge sees the circuit through its valve", 0.4)
    s.toggle(s.f("swith"), "Power")
    s.say("Each valve lets its gauge see the circuit's pressure.")


@of(r"servicetool_ac_recharge_recovery_machine_c01")
def ac_c(s):
    k = s.f("switch11")
    on = s.toggle(k, "Power", "runs the condenser fans")
    s.motor("fans", s.free("fan"), f"1400 if {on} else 0", 0.8, 2, "speed of the fans", AIR(1400, 58))
    s.param("charge", "slider", "Refrigerant in the system", 0, 100, 50, "how full the circuit is, in %")
    g = s.across(s.free("arrow"), 1)
    v = s.across(s.free("switch6|switch7|switch8"), 1)
    for i, (a, b) in enumerate(zip(g, v)):
        w = ["Low-pressure", "Vacuum", "High-pressure"][i]
        s.toggle(b, f"{w} valve", "opens it")
        s.gauge(a, f"{b} * charge / 100", "the gauge sees the circuit through its valve", 0.5, lim=-150)
    s.say("Power runs the fans; each valve lets its gauge see the pressure of the circuit. The names of the valves are estimated.")


@of(r"servicetool_brake_lathe")
def lathe(s):
    on = s.toggle(s.f("switch"), "Power", "turns the brake disc")
    s.motor("spindle", [s.f("rotor")], f"150 if {on} else 0", 0.4, 0.8, "speed of the spindle", None, (12, 62, 150))
    w = s.across(s.free("handlewheel"), 1)
    for c, slide, lab in zip(w, (s.f("cutter"), s.f("part")), ("Cutter feed", "Cross feed")):
        d = s.direct(slide, lab, "moves it, in mm; its handwheel turns")
        s.place(c, f"{d} * 72", "5 mm a turn")
    s.say("The motor turns the disc; each handwheel turns as its slide moves (5 mm a turn, estimated).")


@of(r"table_deluxe_packing")
def packing(s):
    c, w = s.f("cuttercarriage"), s.f("cuttingwheel")
    d = s.direct(c, "Cutter", "slides it along the table, in mm; its wheel rolls")
    s.place(w, f"{d} * {n(180 / math.pi / (1000 * s.wheel_radius(s.C[w]['j'])))}", "the wheel rolls on the paper")
    s.say("The cutting wheel rolls as the cutter slides.")


@of(r"testingtool_brake_testing_station")
def brake_test(s):
    on = s.power("Rollers", "runs the rollers")
    ref = s.C[s.free("roller")[0]]["j"]["ax"]
    s.motor("rollers", [(c, 1 if dot(s.C[c]["j"]["ax"], ref) > 0 else -1) for c in s.free("roller")], f"55 if {on} else 0", 0.6, 0.8, "speed of the rollers", ("200", 62, 55))
    s.param("raise_ramps", "slider", "Fold the ramps", 0, 100, 0, "in %: all four together")
    for c in s.free("ramp"):
        s.follow(c, "raise_ramps / 100", "folded together", 0.1)
    s.say("Rollers drives the rollers together, all the same way; the four ramps fold together.")


@of(r"testingtool_wheel_balancing")
def balancer(s):
    b = s.f("button")
    s.press(b, "Start", "spins the wheel for a measurement")
    s.state("spin_s", "s", "seconds of drive left")
    s.law("spin_s", "set", f"6 if {b} > 0.5 else max(0, spin_s - dt)", "the motor drives it for about 6 s and brakes")
    s.motor("shaft", [s.f("adapterhookup")], "180 if spin_s > 0 else 0", 0.8, 0.5, "speed of the shaft", None, (16, 52, 180))
    s.say("Start spins the shaft for about six seconds and brakes it.")


@of(r"tiretool_tire_changer")
def tire_changer(s):
    p = s.across(s.free("pedal"), 1)
    pd = [s.press(c, l, d) for c, l, d in ((p[3], "Pedal: turntable", "turns it while it is held"), (p[1], "Pedal: bead breaker", "swings the breaker while it is held"), (p[0], "Pedal: column", "tilts the column on the real machine; it is fixed in this asset"))]
    k = p[2]
    s.press(k, "Pedal: clamps", "each press opens or closes the four jaws")
    s.state("clamp_before", "bool", "memory of the pedal")
    s.state("clamps_in", "bool", "jaws closed on the rim")
    s.law("clamps_in", "set", f"(1 - clamps_in) if {k} > 0.5 and clamp_before < 0.5 else clamps_in", "it changes at each press")
    s.law("clamp_before", "set", k, "bookkeeping", False)
    for j in s.free("clampjaw"):
        s.follow(j, "clamps_in * 0.8", "the four move together", 0.35)
    s.motor("table", [s.f("body2")], f"7 if {pd[0]} else 0", 0.2, 0.2, "speed of the turntable", None, (30, 58, 7))
    b1, b2 = s.f("breaker1"), s.f("breaker2")
    s.follow(b1, f"(1 if {pd[1]} else 0)", "pushed by the cylinder", 0.3)
    s.direct(b2, "Turn the breaker blade")
    s.direct(s.f("arm"), "Mounting arm")
    s.say("The pedals work the machine: turntable, clamps (all four jaws together) and bead breaker. Which pedal does what is estimated.")


@of(r"trolley_cleaning_a01")
def mop_trolley(s):
    h, p = s.f("handle_main"), s.f("press")
    d = s.direct(h, "Wringer lever")
    s.follow(p, f"abs({d}) / {n(abs(s.C[h]['far']))}", "the lever pushes the press down on the mop", 0.06)
    s.say("The lever works the wringer.")


@of(r"warehouse_firealarm")
def alarm(s):
    c = s.f("trigger")
    s.control(c, "toggle", "Pull", 0, 1, 0, "pull it down to give the alarm; push it back to reset", c)
    s.place(c, f"{n(s.C[c]['far'])} * {c}", "it stays down", 0.08)
    s.state("alarm", "bool", "the alarm is sounding")
    s.law("alarm", "set", f"1 if {c} > 0.5 else 0", "until it is reset", False)
    s.sound("siren", "square", "820 + 130 * (1 if (t_s % 1) < 0.5 else -1)", "76", "alarm > 0.5", c)
    s.state("t_s", "s", "time, for the siren")
    s.law("t_s", "ode", "1", "clock", False)
    s.say("Pulling it down gives the alarm (heard) until it is pushed back.")


@of(r"xray_machine_buckystand")
def bucky(s):
    c = s.f("slidingcontainer")
    b = s.across(s.free("button"), 2)
    up = s.press(b[0], "Up", "raises it while held")
    dn = s.press(b[1], "Down", "lowers it while held")
    s.press(b[2], "Brake")
    s.press(b[3], "Light")
    e = s.C[c]
    s.state("height_mm", "mm", "height of the detector from the modelled position", 0, e["lo"], e["hi"])
    s.law("height_mm", "ode", f"150 * ((1 if {up} else 0) - (1 if {dn} else 0))", "the motor moves it 150 mm a second")
    s.moves(c, "height_mm")
    s.sound("motor", "saw", "90", "46", f"{up} or {dn}".replace(f"({b[0]} > 0.5)", f"abs({b[0]}_pos) > 1").replace(f"({b[1]} > 0.5)", f"abs({b[1]}_pos) > 1"), c)
    s.say("Up and Down move the detector while they are held, to the ends of its column. Which button is which is estimated.")


@of(r"interiorpart_dashboard")
def dashboard(s):
    g = sorted([c for c in s.free("arrow") if not s.C[c]["turns"]], key=lambda c: -s.C[c]["j"]["r"])
    big, small = sorted(g[:2], key=lambda c: s.pos(c)[1]), sorted(g[2:], key=lambda c: s.pos(c)[1])
    for c, (l, top, u) in list(zip(big, (("Engine speed", 8000, "rpm"), ("Road speed", 240, "km/h")))) + list(zip(small, (("Coolant temperature", 100, "%"), ("Fuel", 100, "%")))):
        s.reading(c, l, top, u)
    for c in s.free("arrow"):
        if s.C[c]["j"]["r"] < 0.005:
            s.direct(c, "Trip knob " + ("left" if s.pos(c)[1] < 0 else "right"))
    s.say("Each needle follows its reading; which dial is which, and the scales, are estimated.")


@of(r"servicetool_fluid_pump")
def fluid_pump(s):
    a, b = s.f("arrow1"), s.f("arrow2")
    s.reading(a, "Fluid pumped", 100, "%")
    s.param("air_bar", "slider", "Air supply", 0, 10, 0, "pressure of the workshop air, in bar")
    t = s.f("tap4")
    d = s.direct(t, "Air tap")
    s.place(b, f"{n(s.C[b]['hi'])} * min(1, air_bar / 10) * step({d} - 20)", "the gauge sees the air once its tap is open", 0.3)
    s.say("The gauge shows the air pressure when the air tap is open.")


@of(r"computer_scanner_barcode")
def scanner(s):
    t = [c for c in s.free() if re.search("scanner_button|^button$|^buttom$", s.C[c]["base"])]
    t = t or s.free()[:1]
    s.press(t[0], "Trigger", "press it: it reads and beeps")
    s.sound("beep", "sine", "2700", "66", f"abs({t[0]}_pos) > {n(abs(s.inward(t[0])) * 0.6)}", t[0], {"a": 0.002, "d": 0.12, "s": 0, "r": 0.02})
    s.say("The trigger reads a code: it beeps.")


@of(r"lighting_|monitor_c|fixture_switch|socket_a04")
def switches(s):
    cs = s.across(s.free("button|switch|switcher"))
    for c in cs:
        if s.C[c]["turns"]:
            s.direct(c, "Menu wheel")
        elif "monitor" in s.asset:
            s.press(c, "Button " + str(1 + [x for x in cs if not s.C[x]["turns"]].index(c)))
        else:
            s.toggle(c, "Power" if "lighting" in s.asset else None)


@of(r"warehouse_conveyorbelt|conveyor_belt")
def conveyor(s):
    stops = s.across(s.free("button.*"))
    r = s.free(".*roller.*")
    cond = ["1"]
    if stops:
        lab = s.names(stops)
        for c in stops:
            s.toggle(c, ("Emergency stop" + (" " + lab[c].split()[-1] if lab[c].split()[-1].isdigit() else ", " + lab[c].split()[0].lower())) if len(stops) > 1 else "Emergency stop", "push it in: the belt stops until it is out")
        cond = [f"{c} < 0.5" for c in stops]
    r += s.free("mainbody")
    main = [c for c in r if "mini" not in s.C[c]["base"] and "small" not in s.C[c]["base"]]
    near = lambda c: min(main, key=lambda m: sum((a - b) ** 2 for a, b in zip(s.pos(m), s.pos(c))))      # noqa: E731
    br = [c for c in s.free() if re.search("brac", s.C[c]["base"])]
    held = {s.C[c]["j"]["b1"] for c in br}
    cross_ = [c for c in r if c not in main and s.C[c]["j"]["b0"] not in held and abs(dot(s.C[c]["j"]["ax"], s.C[near(c)]["j"]["ax"])) < 0.5]
    s.rollers([c for c in r if c not in cross_], " and ".join(cond))
    if cross_:
        s.rollers(cross_, " and ".join(cond), 0.5, "cross", "Cross rollers speed", "speed of the small rollers that take the goods off sideways, m/s")
    br = [c for c in s.free() if re.search("brac", s.C[c]["base"])]
    if br:
        s.param("diverters", "slider", "Turn the diverters", -45, 45, 0, "aims the small rollers, in degrees")
        st = s.state("diverted", "deg", "angle of the diverters")
        s.law(st, "lag", "diverters", "all together", True, tau=0.2)
        for c in br:
            s.moves(c, st)
    if stops:
        s.say("Any emergency stop halts the belt.")


@of(r"testingtool_battery_analyzer_a01|testingtool_multimeter")
def meter(s):
    k = s.f("knob")
    e = s.C[k]
    s.control(k, "hinge", "Range selector", e["lo"], e["hi"], 0, "turns it, in degrees", k)
    s.place(k, f"clamp(floor({k} / 15 + 0.5) * 15, {n(e['lo'])}, {n(e['hi'])})", "it clicks every 15 degrees (estimated)", 0.04)


@of(r"appliance_radio_old")
def radio(s):
    k = s.across([c for c in s.free("button") if s.C[c]["lo"] < -8], 1)
    lab = ["Record", "Play", "Rewind", "Fast forward", "Stop / eject", "Pause"]
    keys, st = [c for i, c in enumerate(k) if i < 4], (k[4] if len(k) > 4 else k[-1])
    s.keys(keys + [st], [1, 2, 3, 4, 0], "tape_mode", "tape mode", lab[:4] + [lab[4]])
    if len(k) > 5:
        s.toggle(k[5], "Pause")
    if s.free("door"):
        d = s.free("door")[0]
        s.state("stop_before", "bool", "memory of the stop key")
        s.state("ejected", "bool", "cassette door open")
        s.law("ejected", "set", f"0 if tape_mode > 0.5 else (1 - ejected if {st} > 0.5 and stop_before < 0.5 else ejected)", "Stop with the tape stopped opens it; again closes it")
        s.law("stop_before", "set", st, "bookkeeping", False)
        s.follow(d, "ejected", "opened by the eject key", 0.12)
    s.say("The tape keys are interlocked: one stays down until another or Stop is pressed; Stop again opens the cassette door. The order of the keys is estimated.")


# ------------------------------------------------------------------ whatever is left
WHEEL = re.compile(r"wheel|tire|tyre|caster|\brim\b|^rim|^wh$|swiveling|^roller$|^steel|supportwheel|wholder|wheelholder")
FORK = re.compile(r"wheel|support|holder|base|frame|joint|caster|attachment|stand|swiveling|carriage|arc|wholder|fork|^pivot|hingde|^leg\d_")
NOT_GROUND = re.compile(r"steering_wheel|mouse|cutting|valve|faucet|dashboard")
ONOFF = re.compile(r"switch|swith|toggle")
KNOB = re.compile(r"knob|dial|switch|valve|rele|tap|selector|cap")


def rest(s):
    left = lambda: [c for c in s.free() if s.C[c]["j"]]                    # noqa: E731
    up = lambda c: abs(s.C[c]["j"]["ax"][2])                               # noqa: E731
    if not NOT_GROUND.search(s.asset):
        truck = s.asset.startswith("handtruck")
        low = s.geo["lo"][2] + (0.9 * s.size[2] if truck else max(0.45 * s.size[2], 0.15))
        turny = [c for c in left() if s.C[c]["rev"] and s.C[c]["hi"] - s.C[c]["lo"] >= 119 and s.C[c]["j"].get("n")]
        w = [c for c in turny if WHEEL.search(s.C[c]["base"]) and up(c) < 0.35 and s.C[c]["turns"] and s.pos(c)[2] < low]
        if w:
            z = s.geo["lo"][2]
            w = w if truck else [c for c in w if s.C[c]["j"]["lo"][2] < z + 0.12 * s.size[2] + 0.02 or len(w) < 3] or w
            fork = [c for c in turny if c not in w and up(c) > 0.65 and FORK.search(s.C[c]["base"]) and s.pos(c)[2] < low
                    and any(s.C[k]["j"]["b0"] == s.C[c]["j"]["b1"] for k in w)]
            fork += [c for c in turny if c not in w + fork and up(c) > 0.65 and WHEEL.search(s.C[c]["base"]) and s.pos(c)[2] < low]
            s.roll(w)
            s.swivel(fork)
        else:
            fork = [c for c in turny if up(c) > 0.65 and WHEEL.search(s.C[c]["base"]) and s.pos(c)[2] < low]
            s.swivel(fork)
    # telescopic rails go with the drawer they carry
    for r in list(s.free("rail")):
        kid = [c for c in left() if s.C[c]["j"]["b0"] == s.C[r]["j"]["b1"] and c != r]
        if not kid:
            continue
        d = kid[0]
        a, b = abs(s.C[r]["far"]), abs(s.C[d]["far"])
        s.control(d, "slider", s._lab(d), 0, a + b, 0, "pulls it out, in mm: the rail and then the drawer", d)
        s.place(r, f"{'-' if s.C[r]['far'] < 0 else ''}{d} * {n(a / (a + b))}", "the telescopic rail does part of the travel", 0, False)
        s.place(d, f"{'-' if s.C[d]['far'] < 0 else ''}{d} * {n(b / (a + b))}", "and the drawer the rest", 0, False)
    for c in s.across(left()) if left() else []:
        if c in s.done:
            continue
        e, b = s.C[c], s.C[c]["base"]
        if re.search(r"arrow|pointer|needle|^index$", b):
            s.reading(c)
        elif re.search(r"button|botton|buttom|horn|^push", b):
            s.press(c)
        elif re.search(r"trigger", b):
            s.trigger(c, s._lab(c))
        elif ONOFF.search(b) and not e["turns"] and (e["hi"] - e["lo"]) <= 100:
            s.toggle(c)
        elif re.search("brake", b) and e["rev"] and not e["turns"]:
            s.toggle(c, None, "puts it on and off")
        elif e["turns"] and KNOB.search(b) and "tap" not in b:
            s.direct(c, lim=(0, 270))
        else:
            s.direct(c)
    for c in s.free():                                                     # joints the scene does not carry
        s.notes.append(f"{c}: the asset does not let the scene move this part; it has no control")
        s.done[c] = None


def build(s):
    s._names = s.names(s.order)
    for rx, f in R:
        if rx.match(s.asset):
            f(s)
    rest(s)
    if not s.logic:
        s.say("Each part moves by hand within the limits of its joint; none of them works another.")
    return s
