"""The two watches as their Casio guides tell them: module 3229 (DW-5600E) and module 593 (F-91W).

Each function returns {controls, state, behaviors, effects, cells...}: plain spec entries (see SCHEMA.md). The order of the
behaviors is the order they run in, every substep: button edges, what they do in the present mode, the clock, the alarms,
and last what the display shows. A digit is a state (-1 blank, 0-9, 10 a dash); a segment is a visibility effect on it.
"""
SEG = {"a": (0, 2, 3, 5, 6, 7, 8, 9), "b": (0, 1, 2, 3, 4, 7, 8, 9), "c": (0, 1, 3, 4, 5, 6, 7, 8, 9), "d": (0, 2, 3, 5, 6, 8, 9),
       "e": (0, 2, 6, 8), "f": (0, 4, 5, 6, 8, 9), "g": (2, 3, 4, 5, 6, 8, 9, 10)}
WORDS = ("SU", "MO", "TU", "WE", "TH", "FR", "SA", "AL", "TR", "ST")                     # codes 0..9 of `word`
GLYPH = {"S": "acdfg", "U": "bcdef", "M": "abcefi", "O": "abcdef", "T": "ail", "W": "bcdefl", "E": "adefg", "H": "bcefg",
         "F": "aefg", "R": "abcefg", "A": "abcefg", "L": "def"}                          # i, l: the centre strokes
DAYS = ("Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday")
DIAS = ("Domingo", "Lunes", "Martes", "Miércoles", "Jueves", "Viernes", "Sábado")


def among(codes):
    return "1 if (" + " or ".join(f"abs(x - {k}) < 0.5" for k in codes) + ") else 0" if codes else "0"


class Law:
    def __init__(self, src):
        self.src, self.state, self.beh, self.eff = src, [], [], []

    def st(self, i, init, unit, desc, lo=None, hi=None):
        d = {"id": i, "init": init, "unit": unit, "desc": desc}
        if lo is not None:
            d["min"] = lo
        if hi is not None:
            d["max"] = hi
        self.state.append(d)

    def b(self, target, expr, desc, kind="set", est=False, src=True, **k):
        b = {"id": f"b{len(self.beh):02d}_{target}", "target": target, "kind": kind, "expr": expr, "desc": desc, **k}
        if est:
            b["est"] = True
        elif src:
            b["src"] = self.src
        self.beh.append(b)

    def e(self, state, target, expr, kind="visibility", **k):
        self.eff.append({"state": state, "kind": kind, "target": target, "expr": expr, **k})

    def digit(self, state, cell):
        for s, on in SEG.items():
            self.e(state, f"lcd_{cell}_{s}", among(on))

    def letters(self, state="word"):
        for k in (0, 1):
            for s in "abcdefgil":
                on = [i for i, w in enumerate(WORDS) if s in GLYPH[w[k]]]
                if on:
                    self.e(state, f"lcd_c{k + 1}_{s}", among(on))

    def split(self, num, tens, unit, lead="1", what=""):
        self.b(tens, f"(10 if {num} < -1.5 else -1) if {num} < -0.5 else (floor({num} / 10) if ({num} >= 9.5 or {lead}) else -1)", f"tens digit of {what}", src=False)
        self.b(unit, f"(10 if {num} < -1.5 else -1) if {num} < -0.5 else floor({num}) % 10", f"units digit of {what}", src=False)


def is_(v, k):
    return f"abs({v} - {k}) < 0.5"


def edges(L, pairs):
    for c, e, p in pairs:
        L.st(e, 0, "bool", f"memory of the press edge of {c}")
        L.st(p, 0, "", f"memory of {c}, for its edge")


def digits(L, ids):
    for i in ids:
        L.st(i, -1, "", "display digit (-1 blank, 0-9, 10 a dash)")


BEEP = "ring_s > 0 and ((ring_k < 2.5 and ring_e % 1 < 0.5 and (ring_e * 8) % 1 < 0.5) or (ring_k > 2.5 and (ring_e < 0.0625 or (ring_e > 0.1875 and ring_e < 0.25))))"


def dw5600():
    L = Law("S8")
    S, B = L.st, L.b
    m0, m1, m2, m3, f0 = "mode_idx < 0.5", is_("mode_idx", 1), is_("mode_idx", 2), "mode_idx > 2.5", "set_f < 0.5"
    F = lambda k: is_("set_f", k)                                                      # noqa: E731
    S("clock_s", 82730, "s", "time of day, seconds after midnight (10:58:50 PM as on the official photo)")
    S("day", 30, "", "day of the month")
    S("month", 6, "", "month")
    S("year", 2024, "", "year (2000 to 2099)")
    S("wday", 0, "", "day of the week from the date (0 Sunday to 6 Saturday)")
    S("mode_idx", 0, "", "mode: 0 timekeeping, 1 alarm, 2 countdown timer, 3 stopwatch")
    S("set_f", 0, "", "digits being set, flashing (0 none; timekeeping: 1 seconds 2 hour 3 minutes 4 year 5 month 6 day; alarm: 1 hour 2 minutes 3 month 4 day; timer: 1 hours 2 minutes 3 seconds)")
    S("fmt24", 0, "bool", "24-hour format")
    S("alarm_st", 3, "", "alarm and hourly signal: 0 both off, 1 alarm only, 2 signal only, 3 both on")
    S("alarm_on", 1, "bool", "alarm on (its mark shows)")
    S("sig_on", 1, "bool", "hourly time signal on (its bell shows)")
    S("al_m", 0, "min", "alarm time, minutes after midnight (12:00 AM)")
    S("al_mon", 0, "", "alarm month (0 = -, any month)")
    S("al_day", 0, "", "alarm day (0 = --, any day)")
    S("tm_set", 600, "s", "countdown start time (0 = 24 hours)")
    S("tm_s", 600, "s", "countdown time left")
    S("tm_run", 0, "bool", "countdown timer running")
    S("tm_auto", 0, "bool", "countdown auto repeat (AUTO shows)")
    S("sw_run", 0, "bool", "stopwatch running")
    S("sw_s", 0, "s", "stopwatch elapsed time")
    S("sp_on", 0, "bool", "split time on the display")
    S("sp_s", 0, "s", "split time")
    S("fl_on", 1, "bool", "Flash Alert on (its mark shows)")
    S("el_hold", 0, "s", "time the backlight still stays on", 0)
    S("el", 0, "", "EL backlight luminance 0 to 1")
    S("ring_k", 0, "", "what sounds: 1 alarm, 2 end of the countdown, 3 hourly signal")
    S("ring_s", 0, "s", "time the sound still lasts", 0)
    S("beep", 0, "bool", "piezo buzzer sounding")
    S("battery_V", 3.0, "V", "CR2016 terminal voltage")
    S("current_uA", 2.0, "uA", "supply current")
    S("used_mAh", 0, "mAh", "charge drawn from the 90 mAh cell")
    edges(L, (("adjust", "ae", "a_prev"), ("start_stop", "be", "b_prev"), ("mode", "ce", "m_prev"), ("light", "de", "d_prev")))
    for i, d in (("hush", "a press that only stops the sound"), ("a_hold", "how long A is held"), ("b_hold", "how long B is held"),
                 ("idle_s", "time since the last button"), ("inc", "one step up of the digits being set"), ("nd", "midnight passed"), ("dim", "days of this month"),
                 ("min_prev", "the last minute"), ("newmin", "a new minute began"), ("al_go", "A held in alarm mode"), ("al_tr", "alarm due"),
                 ("sg_tr", "hourly signal due"), ("tm_ent", "A enters the timer setting"), ("tm_tr", "countdown at zero"), ("tm_end", "finished countdown waiting for its sound to end"),
                 ("sp_go", "A in the stopwatch"), ("used", "a button was used in this mode"), ("c_mode", "C changes the mode"), ("ring_e", "time since the sound began"), ("bl", "flashing digits dark")):
        S(i, 1378 if i == "min_prev" else 30 if i == "dim" else 0, "s" if i.endswith("_s") or "hold" in i or i == "ring_e" else "", "memory: " + d)
    for c, e, p in (("adjust", "ae", "a_prev"), ("start_stop", "be", "b_prev"), ("mode", "ce", "m_prev"), ("light", "de", "d_prev")):
        B(e, f"1 if ({c} > 0.5 and {p} < 0.5) else 0", f"{c} goes down", src=False)
        B(p, c, "edge memory", src=False)
    B("hush", "1 if (ring_s > 0 and ring_k < 2.5 and ae + be + ce + de > 0.5) else 0", "any button stops the alarm, and does only that")
    B("ring_s", "0 if hush > 0.5 else ring_s", "the sound stopped by a button")
    B("a_hold", "(-1e6 if hush > 0.5 else a_hold + dt) if adjust > 0.5 else 0", "A held", src=False)
    B("b_hold", "(-1e6 if hush > 0.5 else b_hold + dt) if start_stop > 0.5 else 0", "B held", src=False)
    for e in ("ae", "be", "ce", "de"):
        B(e, f"0 if hush > 0.5 else {e}", "a press that stopped the sound does nothing else", src=False)
    B("idle_s", "0 if adjust + start_stop + mode + light > 0.5 else idle_s + dt", "time since the last button", src=False)
    B("inc", "1 if (set_f > 0.5 and (be > 0.5 or (b_hold > 1 and floor(b_hold * 8) != floor((b_hold - dt) * 8)))) else 0", "B adds one to the flashing digits; held, it runs fast (after 1 s, 8 a second: est.)")
    B("fl_on", f"1 - fl_on if ({m0} and {f0} and b_hold >= 2 and b_hold - dt < 2) else fl_on", "B held about 2 s in timekeeping switches Flash Alert")
    B("fmt24", f"1 - fmt24 if ({m0} and set_f > 0.5 and de > 0.5) else fmt24", "D while the time is being set switches 12/24 hours")
    # the clock and the calendar
    B("clock_s", "1", "32.768 kHz quartz (15 s a month at most)", kind="ode")
    B("clock_s", f"clock_s if not ({m0} and inc > 0.5) else (60 * floor(clock_s / 60) + (60 if clock_s % 60 >= 30 else 0) if {F(1)} else ((clock_s + 3600) % 86400 if {F(2)} else ((clock_s + (60 if floor(clock_s / 60) % 60 < 58.5 else -3540)) if {F(3)} else clock_s)))",
      "setting: the seconds go to 00 (from 30 up, the minute gains one); hour and minutes one more")
    B("nd", "1 if clock_s >= 86400 else 0", "midnight", src=False)
    B("clock_s", "clock_s - 86400 * nd", "a new day starts at 0", src=False)
    B("year", f"2000 + (year - 1999) % 100 if ({m0} and {F(4)} and inc > 0.5) else year", "setting the year, 2000 to 2099")
    B("month", f"month % 12 + 1 if ({m0} and {F(5)} and inc > 0.5) else month", "setting the month")
    B("dim", "(29 if year % 4 < 0.5 else 28) if abs(month - 2) < 0.5 else 30 + (month + floor(month / 8)) % 2", "days of the month, leap years included")
    B("day", f"day % dim + 1 if ({m0} and {F(6)} and inc > 0.5) else min(day, dim)", "setting the day")
    B("day", "day + nd", "a day passes")
    B("month", "month + (1 if day > dim else 0)", "a month passes")
    B("day", "1 if day > dim else day", "the first of the month")
    B("year", "year + (1 if month > 12.5 else 0)", "a year passes")
    B("month", "1 if month > 12.5 else month", "January")
    B("year", "2000 if year > 2099.5 else year", "the calendar ends in 2099")
    B("wday", "(365 * (year - 2000) + floor((year - 1997) / 4) + floor((367 * month - 362) / 12) - (0 if month < 2.5 else (1 if year % 4 < 0.5 else 2)) + day - 1 + 6) % 7", "the day of the week follows the date")
    # the alarm
    B("al_m", f"al_m if not ({m1} and inc > 0.5) else ((al_m + 60) % 1440 if {F(1)} else (al_m + (1 if al_m % 60 < 58.5 else -59) if {F(2)} else al_m))", "setting the alarm's hour and minutes")
    B("al_mon", f"(al_mon + 1) % 13 if ({m1} and {F(3)} and inc > 0.5) else al_mon", "setting the alarm's month; - = every month")
    B("al_day", f"(al_day + 1) % 32 if ({m1} and {F(4)} and inc > 0.5) else al_day", "setting the alarm's day; -- = every day")
    B("al_go", f"1 if ({m1} and {f0} and a_hold >= 1 and a_hold - dt < 1) else 0", "A pressed in alarm mode until the hour flashes (1 s: est.)")
    B("alarm_st", f"(alarm_st + 1) % 4 if ({m1} and {f0} and be > 0.5) else (alarm_st + 1 if (al_go > 0.5 and alarm_st % 2 < 0.5) else alarm_st)", "B in alarm mode: both off, alarm only, signal only, both on; setting the alarm switches it on")
    B("alarm_on", "alarm_st % 2", "alarm on")
    B("sig_on", "1 if alarm_st > 1.5 else 0", "hourly time signal on")
    B("newmin", f"1 if (floor(clock_s / 60) != min_prev and not ({m0} and set_f > 0.5)) else 0", "a new minute (not one being set)", src=False)
    B("min_prev", "floor(clock_s / 60)", "minute memory", src=False)
    B("al_tr", f"1 if (newmin > 0.5 and alarm_on > 0.5 and abs(min_prev - al_m) < 0.5 and (al_mon < 0.5 or abs(al_mon - month) < 0.5) and (al_day < 0.5 or abs(al_day - day) < 0.5) and not ({m1} and set_f > 0.5)) else 0",
      "daily, date, 1-month and monthly alarm: the month and the day count only when they are set")
    B("sg_tr", "1 if (newmin > 0.5 and sig_on > 0.5 and min_prev % 60 < 0.5 and al_tr < 0.5 and ring_s <= 0) else 0", "every hour on the hour")
    # the countdown timer
    B("tm_ent", f"1 if ({m2} and {f0} and ae > 0.5 and tm_run < 0.5 and tm_s >= (tm_set if tm_set > 0 else 86400) - 0.001) else 0", "A at the start time enters the setting")
    B("tm_set", f"tm_set if not ({m2} and inc > 0.5) else ((tm_set + 3600) % 86400 if {F(1)} else (tm_set + (60 if floor(tm_set / 60) % 60 < 58.5 else -3540) if {F(2)} else tm_set + (1 if tm_set % 60 < 58.5 else -59)))", "setting the hours, minutes and seconds of the countdown")
    B("tm_auto", f"1 - tm_auto if ({m2} and set_f > 0.5 and de > 0.5) else tm_auto", "D while the timer is being set switches auto repeat")
    B("tm_run", f"1 - tm_run if ({m2} and {f0} and be > 0.5) else tm_run", "B starts and stops the countdown")
    B("tm_s", f"(tm_set if tm_set > 0 else 86400) if ({m2} and ((ae > 0.5 and {f0} and tm_run < 0.5) or inc > 0.5)) else tm_s", "A, with the timer stopped, puts it back to its start time")
    B("tm_s", "-tm_run", "countdown", kind="ode")
    B("tm_tr", "1 if (tm_run > 0.5 and tm_s < 0.0005) else 0", "the end of the countdown")
    B("tm_s", "(tm_set if tm_set > 0 else 86400) if ((tm_tr > 0.5 and tm_auto > 0.5) or (tm_end > 0.5 and ring_s <= 0)) else max(tm_s, 0)", "with auto repeat it starts again; without, it goes back to the start time after the sound")
    B("tm_end", "1 if (tm_tr > 0.5 and tm_auto < 0.5) else (0 if ring_s <= 0 else tm_end)", "waiting for the end of the sound", src=False)
    B("tm_run", "0 if (tm_tr > 0.5 and tm_auto < 0.5) else tm_run", "without auto repeat it stops at zero")
    # the buzzer
    B("ring_k", "1 if al_tr > 0.5 else (2 if tm_tr > 0.5 else (3 if sg_tr > 0.5 else ring_k))", "what sounds", src=False)
    B("ring_e", "0 if al_tr + tm_tr + sg_tr > 0.5 else ring_e + dt", "time since it began", src=False)
    B("ring_s", "20 if al_tr > 0.5 else (10 if tm_tr > 0.5 else (0.5 if sg_tr > 0.5 else ring_s - dt))", "the alarm sounds 20 s, the timer 10 s, the hourly signal is a short beep")
    B("beep", f"1 if ({BEEP}) else 0", "the rhythm of the beeps", est=True)
    # the stopwatch
    B("sp_go", f"1 if ({m3} and ae > 0.5) else 0", "A in the stopwatch", src=False)
    B("sw_s", "0 if (sp_go > 0.5 and sw_run < 0.5 and sp_on < 0.5) else sw_s", "A, stopped: back to zero")
    B("sp_s", "sw_s if (sp_go > 0.5 and sp_on < 0.5) else sp_s", "A, running: the time up to that point")
    B("sp_on", "(0 if sp_on > 0.5 else sw_run) if sp_go > 0.5 else sp_on", "A shows the split time, A again releases it; the stopwatch goes on inside")
    B("sw_run", f"1 - sw_run if ({m3} and be > 0.5) else sw_run", "B starts and stops the stopwatch")
    B("sw_s", "sw_run", "stopwatch", kind="ode")
    B("sw_s", "sw_s % 86400", "after 23:59'59 it starts again (est.)", est=True)
    # what C and A do to the mode and to the setting
    B("c_mode", f"1 if (ce > 0.5 and {f0}) else 0", "C out of the setting", src=False)
    B("used", "1 if (mode_idx > 0.5 and ae + be > 0.5) else used", "a button was used in this mode", src=False)
    B("set_f", f"0 if idle_s > 180 else (1 if (al_go > 0.5 or tm_ent > 0.5) else ((0 if set_f > 0.5 else (1 if {m0} else 0)) if ae > 0.5 else (set_f % (6 if {m0} else (4 if {m1} else 3)) + 1 if (ce > 0.5 and set_f > 0.5) else set_f)))",
      "A starts and ends the setting, C goes to the next digits; after a few minutes without a button it ends by itself (3 min: est.)")
    B("mode_idx", "(0 if (used > 0.5 and mode_idx > 0.5) else (mode_idx + 1) % 4) if c_mode > 0.5 else mode_idx", "C: timekeeping, alarm, countdown timer, stopwatch; after an operation it returns to timekeeping")
    B("used", "0 if c_mode > 0.5 else used", "a new mode", src=False)
    # light and supply
    B("el_hold", "0 if al_tr + tm_tr > 0.5 else (2 if light > 0.5 else el_hold - dt)", "D lights the display until about 2 s after it is released; an alarm that starts turns it off")
    B("el", "(1 if (el_hold > 0 or (fl_on > 0.5 and ring_s > 0 and (ring_e % 1 < 0.5 or ring_k > 2.5))) else 0) * clamp((battery_V - 2.3) / 0.4, 0, 1)", "EL panel; with Flash Alert it flashes with the sound (rhythm: est.)", kind="lag", tau=0.06)
    B("current_uA", "2.0 + 3000 * el + 1500 * beep", "supply current", est=True)
    B("used_mAh", "current_uA / 1000 / 3600", "charge integral", kind="ode", src=False)
    B("battery_V", "3.0 - 0.12 * el - 0.3 * used_mAh / 90", "voltage drop under the EL load, slow discharge of the CR2016", est=True)
    # the display
    for i, d in (("hr", "hour now"), ("big_a", "left pair of the big row"), ("big_b", "middle pair of the big row"), ("big_c", "small pair"), ("win_a", "left pair of the window"), ("win_b", "right pair of the window"),
                 ("tc", "countdown shown"), ("sv", "stopwatch time shown"), ("long", "stopwatch over 60 minutes"), ("word", "letters: 0-6 SU to SA, 7 AL, 8 TR, 9 ST")):
        S(i, 0, "s" if i in ("tc", "sv") else "", "display: " + d + ("" if i in ("tc", "sv", "long", "word", "hr") else " (-1 blank, -2 dashes)"))
    S("pm_on", 1, "bool", "display: PM mark")
    digits(L, ("d1", "d2", "d3", "d4", "d5", "d6", "w1", "w2", "w3", "w4"))
    h = lambda v: f"({v} if fmt24 > 0.5 else ({v} + 11) % 12 + 1)"                       # noqa: E731
    for i, d in (("mi", "minutes of the time"), ("se", "seconds of the time"), ("alh", "hour of the alarm, 24 h"), ("alm", "minutes of the alarm"), ("big_h", "hours left"), ("big_m", "minutes left"), ("big_s", "seconds left")):
        S(i, 0, "", "display: " + d)
    B("mi", "floor(clock_s / 60) % 60", "minutes", src=False)
    B("se", "floor(clock_s) % 60", "seconds", src=False)
    B("alh", "floor(al_m / 60)", "hour of the alarm", src=False)
    B("alm", "al_m % 60", "minutes of the alarm", src=False)
    B("bl", "1 if (set_f > 0.5 and idle_s % 1 > 0.5) else 0", "the selected digits flash (once a second: est.)")
    B("hr", h("floor(clock_s / 3600)"), "the hour in the chosen format")
    B("tc", f"tm_set if ({m2} and set_f > 0.5) else -floor(0.001 - tm_s) % 86400", "countdown in whole seconds; 24 hours show as 0:00'00")
    B("big_h", "floor(tc / 3600)", "hours left", src=False)
    B("big_m", "floor(tc / 60) % 60", "minutes left", src=False)
    B("big_s", "tc % 60", "seconds left", src=False)
    B("sv", "sp_s if sp_on > 0.5 else sw_s", "split or running time")
    B("long", "1 if sv >= 3600 else 0", "from 60 minutes on: hours, minutes and seconds")
    B("big_a", f"-1 if (bl > 0.5 and (({m0} and {F(2)}) or (({m1} or {m2}) and {F(1)}))) else (hr if {m0} else ({h('floor(al_m / 60)')} if {m1} else (floor(tc / 3600) if {m2} else (floor(sv / 3600) if long > 0.5 else floor(sv / 60)))))", "hours (stopwatch: minutes)")
    B("big_b", f"-1 if (bl > 0.5 and (({m0} and {F(3)}) or (({m1} or {m2}) and {F(2)}))) else (floor(clock_s / 60) % 60 if {m0} else (al_m % 60 if {m1} else (floor(tc / 60) % 60 if {m2} else (floor(sv / 60) % 60 if long > 0.5 else floor(sv) % 60))))", "minutes (stopwatch: seconds)")
    B("big_c", f"-1 if ({m1} or (bl > 0.5 and (({m0} and {F(1)}) or ({m2} and {F(3)})))) else (floor(clock_s) % 60 if {m0} else (tc % 60 if {m2} else (floor(sv) % 60 if long > 0.5 else floor(sv * 100 + 0.001) % 100)))", "seconds (stopwatch: 1/100 s)")
    B("win_a", f"-1 if (bl > 0.5 and (({m0} and ({F(4)} or {F(5)})) or ({m1} and {F(3)}))) else ((floor(year / 100) if {F(4)} else month) if {m0} else ((al_mon if al_mon > 0.5 else -2) if {m1} else hr))", "month, or the time in the timer and the stopwatch (the year, while it is set: est.)")
    B("win_b", f"-1 if (bl > 0.5 and (({m0} and ({F(4)} or {F(6)})) or ({m1} and {F(4)}))) else ((year % 100 if {F(4)} else day) if {m0} else ((al_day if al_day > 0.5 else -2) if {m1} else floor(clock_s / 60) % 60))", "day, or the minutes of the time")
    B("word", f"wday if {m0} else mode_idx + 6", "day of the week, or the mode: AL, TR, ST")
    B("pm_on", f"1 if (fmt24 < 0.5 and (({m0} and clock_s >= 43200) or ({m1} and al_m >= 720))) else 0", "afternoon in the 12-hour format")
    L.split("big_a", "d1", "d2", f"({m3} and long < 0.5)", "the hours")
    L.split("big_b", "d3", "d4", "0 < 1", "the minutes")
    L.split("big_c", "d5", "d6", "0 < 1", "the seconds")
    L.split("win_a", "w1", "w2", "1 < 0", "the window's left pair")
    B("w1", "-1 if win_a < -0.5 else w1", "one dash for the month", src=False)
    L.split("win_b", "w3", "w4", f"(mode_idx > 1.5 or ({m0} and {F(4)}))", "the window's right pair")
    for s, c in (("d1", "h1"), ("d2", "h2"), ("d3", "m1"), ("d4", "m2"), ("d5", "s1"), ("d6", "s2"), ("w1", "w1"), ("w2", "w2"), ("w3", "w3"), ("w4", "w4")):
        L.digit(s, c)
    L.letters()
    sw = f"{m3} and long < 0.5"
    for t, s, x in (("wave", "alarm_on", "x"), ("bell", "sig_on", "x"), ("flash", "fl_on", "x"), ("pm", "pm_on", "x"), ("auto", "tm_auto", f"1 if (x > 0.5 and {m2}) else 0"),
                    ("dash", "mode_idx", f"1 if (x < 1.5 and not ({m0} and {F(4)})) else 0"), ("wcolon", "mode_idx", "1 if x > 1.5 else 0"),
                    ("colon", "mode_idx", f"0 if ({sw}) else 1"), ("min_l", "mode_idx", f"1 if ({sw}) else 0"),
                    ("min_r", "mode_idx", f"1 if ({m2} or ({sw})) else 0"), ("sec_r", "mode_idx", f"1 if ({sw}) else 0")):
        L.e(s, "lcd_" + t, x)
    L.e("el", "lcd_face", "x", "emissive", color="#54e6d6", nits=60)       # the layer that is seen (`lcd` is the cell under it)
    ctl = {"adjust": "A. Timekeeping: starts and ends the setting of time and date. Alarm: hold 1 s to set it. Timer: sets it, or puts a stopped countdown back. Stopwatch: split time, or back to zero",
           "mode": "C. Timekeeping, alarm (AL), countdown timer (TR), stopwatch (ST). While digits flash: the next digits",
           "start_stop": "B. While digits flash: one more (held, it runs fast). Alarm: alarm and hourly signal on or off. Timer and stopwatch: start and stop. Timekeeping: hold 2 s for Flash Alert",
           "light": "D. Lights the display for 2 s more than it is held. While the time flashes: 12 or 24 hours. While the timer flashes: auto repeat"}
    return L, ctl


def f91w():
    L = Law("S3")
    S, B = L.st, L.b
    m0, m1, m2, m3, f0 = "mode_idx < 0.5", is_("mode_idx", 1), is_("mode_idx", 2), "mode_idx > 2.5", "set_f < 0.5"
    F = lambda k: is_("set_f", k)                                                      # noqa: E731
    S("clock_s", 57188, "s", "time of day, seconds after midnight (15:53:08 as on the reference photo)")
    S("day", 8, "", "date")
    S("month", 12, "", "month")
    S("wday", 0, "", "day of the week (0 Sunday to 6 Saturday), set by hand")
    S("mode_idx", 0, "", "mode: 0 timekeeping, 1 daily alarm, 2 stopwatch, 3 time and calendar setting")
    S("set_f", 0, "", "digits being set, flashing (0 none; setting: 1 seconds 2 hour 3 minutes 4 month 5 date 6 day; alarm: 1 hour 2 minutes)")
    S("fmt24", 1, "bool", "24-hour format")
    S("alarm_st", 3, "", "daily alarm and hourly signal: 0 both off, 1 alarm only, 2 signal only, 3 both on")
    S("alarm_on", 1, "bool", "daily alarm on (its mark shows)")
    S("sig_on", 1, "bool", "hourly time signal on (its bell shows)")
    S("al_m", 420, "min", "alarm time, minutes after midnight (7:00)")
    S("sw_run", 0, "bool", "stopwatch running")
    S("sw_s", 0, "s", "stopwatch time", 0, 3599.99)
    S("sp_on", 0, "bool", "split time on the display")
    S("sp_s", 0, "s", "split time")
    S("lit", 0, "", "LED light 0 to 1")
    S("ring_k", 0, "", "what sounds: 1 daily alarm, 3 hourly signal, 4 confirmation of the stopwatch")
    S("ring_s", 0, "s", "time the sound still lasts", 0)
    S("beep", 0, "bool", "piezo buzzer sounding")
    S("battery_V", 3.0, "V", "CR2016 terminal voltage")
    S("current_uA", 1.5, "uA", "supply current")
    S("used_mAh", 0, "mAh", "charge drawn from the 90 mAh cell")
    pairs = (("light", "le", "l_prev"), ("mode", "ce", "m_prev"), ("alarm_btn", "ae", "a_prev"))
    edges(L, pairs)
    for i, d in (("hush", "a press that only stops the buzzer"), ("a_hold", "how long A is held"), ("idle_s", "time since the last button"), ("inc", "one step up of the digits being set"),
                 ("nd", "midnight passed"), ("dim", "days of this month"), ("min_prev", "the last minute"), ("newmin", "a new minute began"), ("al_tr", "alarm due"), ("sg_tr", "hourly signal due"),
                 ("sp_go", "L in the stopwatch"), ("c_ret", "C while the alarm is being set"), ("ring_e", "time since the sound began"), ("bl", "flashing digits dark")):
        S(i, 953 if i == "min_prev" else 31 if i == "dim" else 0, "s" if i.endswith("_s") or i in ("a_hold", "ring_e") else "", "memory: " + d)
    for c, e, p in pairs:
        B(e, f"1 if ({c} > 0.5 and {p} < 0.5) else 0", f"{c} goes down", src=False)
        B(p, c, "edge memory", src=False)
    B("hush", "1 if (ring_s > 0 and ring_k < 1.5 and le > 0.5) else 0", "L stops the buzzer, and does only that")
    B("ring_s", "0 if hush > 0.5 else ring_s", "the buzzer stopped by L")
    B("le", "0 if hush > 0.5 else le", "a press that stopped the buzzer does nothing else", src=False)
    B("a_hold", "a_hold + dt if alarm_btn > 0.5 else 0", "A held", src=False)
    B("idle_s", "0 if light + mode + alarm_btn > 0.5 else idle_s + dt", "time since the last button", src=False)
    B("inc", "1 if (set_f > 0.5 and (ae > 0.5 or (a_hold > 2 and floor(a_hold * 8) != floor((a_hold - dt) * 8)))) else 0", "A adds one to the flashing digits; held more than 2 s it runs fast (8 a second: est.)")
    B("fmt24", f"1 - fmt24 if ({m0} and ae > 0.5) else fmt24", "A in timekeeping switches 12/24 hours")
    B("clock_s", "1", "32.768 kHz quartz (30 s a month at most)", kind="ode")
    B("clock_s", f"clock_s if not ({m3} and inc > 0.5) else (60 * floor(clock_s / 60) + (60 if clock_s % 60 >= 30 else 0) if {F(1)} else ((clock_s + 3600) % 86400 if {F(2)} else ((clock_s + (60 if floor(clock_s / 60) % 60 < 58.5 else -3540)) if {F(3)} else clock_s)))",
      "setting: the seconds go to 00 (from 30 up the minute gains one, as in the guide's drawing); hour and minutes one more")
    B("nd", "1 if clock_s >= 86400 else 0", "midnight", src=False)
    B("clock_s", "clock_s - 86400 * nd", "a new day starts at 0", src=False)
    B("month", f"month % 12 + 1 if ({m3} and {F(4)} and inc > 0.5) else month", "setting the month")
    B("dim", "28 if abs(month - 2) < 0.5 else 30 + (month + floor(month / 8)) % 2", "days of the month; February always has 28")
    B("day", f"day % dim + 1 if ({m3} and {F(5)} and inc > 0.5) else min(day, dim)", "setting the date")
    B("wday", f"(wday + nd + (1 if ({m3} and {F(6)} and inc > 0.5) else 0)) % 7", "a day passes, or A sets the next day")
    B("day", "day + nd", "a day passes")
    B("month", "month + (1 if day > dim else 0)", "a month passes")
    B("day", "1 if day > dim else day", "the first of the month")
    B("month", "1 if month > 12.5 else month", "January")
    B("al_m", f"al_m if not ({m1} and inc > 0.5) else ((al_m + 60) % 1440 if {F(1)} else al_m + (1 if al_m % 60 < 58.5 else -59))", "setting the alarm's hour and minutes")
    B("alarm_st", f"(alarm_st + 1) % 4 if ({m1} and {f0} and ae > 0.5) else alarm_st", "A in alarm mode: both on, both off, alarm only, signal only")
    B("alarm_on", "alarm_st % 2", "daily alarm on")
    B("sig_on", "1 if alarm_st > 1.5 else 0", "hourly time signal on")
    B("newmin", f"1 if (floor(clock_s / 60) != min_prev and not {m3}) else 0", "a new minute (not one being set)", src=False)
    B("min_prev", "floor(clock_s / 60)", "minute memory", src=False)
    B("al_tr", f"1 if (newmin > 0.5 and alarm_on > 0.5 and abs(min_prev - al_m) < 0.5 and not ({m1} and set_f > 0.5)) else 0", "the alarm time, every day")
    B("sg_tr", "1 if (newmin > 0.5 and sig_on > 0.5 and min_prev % 60 < 0.5 and al_tr < 0.5 and ring_s <= 0) else 0", "every hour on the hour")
    B("sp_go", f"1 if ({m2} and le > 0.5) else 0", "L in the stopwatch", src=False)
    B("sw_s", "0 if (sp_go > 0.5 and sw_run < 0.5 and sp_on < 0.5) else sw_s", "L, stopped: back to zero")
    B("sp_s", "sw_s if (sp_go > 0.5 and sp_on < 0.5) else sp_s", "L, running: the time up to that point")
    B("sp_on", "(0 if sp_on > 0.5 else sw_run) if sp_go > 0.5 else sp_on", "L shows the split time, L again releases it")
    B("sw_run", f"1 - sw_run if ({m2} and ae > 0.5) else sw_run", "A starts and stops the stopwatch")
    B("sw_s", "sw_run", "stopwatch, up to 59'59.99", kind="ode")
    B("ring_k", f"1 if al_tr > 0.5 else (3 if sg_tr > 0.5 else (4 if ({m2} and ae > 0.5) else ring_k))", "what sounds", src=False)
    B("ring_e", f"0 if (al_tr + sg_tr > 0.5 or ({m2} and ae > 0.5)) else ring_e + dt", "time since it began", src=False)
    B("ring_s", f"20 if al_tr > 0.5 else (0.5 if sg_tr > 0.5 else (0.0625 if ({m2} and ae > 0.5) else ring_s - dt))", "the alarm sounds 20 s; the hourly signal and the start and stop of the stopwatch are short beeps")
    B("beep", f"1 if (({BEEP}) or ({m1} and {f0} and a_hold > 1 and (a_hold * 8) % 1 < 0.5 and a_hold % 1 < 0.5)) else 0", "the rhythm of the beeps (est.); A held in alarm mode demonstrates the sound")
    B("c_ret", f"1 if ({m1} and set_f > 0.5 and ce > 0.5) else 0", "C while the alarm is being set", src=False)
    B("set_f", f"((0 if (ce > 0.5 or idle_s > 180) else (set_f % 6 + 1 if le > 0.5 else set_f)) if {m3} else (1 if (ce > 0.5 and {m2}) else ((0 if (ce > 0.5 or idle_s > 180) else ((set_f + 1) % 3 if le > 0.5 else set_f)) if {m1} else 0)))",
      "L goes to the next digits (alarm: hour, minutes, done); C ends; after a few minutes without a button it ends by itself (3 min: est.)")
    B("mode_idx", f"(0 if c_ret > 0.5 else (mode_idx + 1) % 4) if ce > 0.5 else (0 if ({m3} and {f0}) else mode_idx)", "C: timekeeping, daily alarm, stopwatch, setting; while the alarm is being set, back to timekeeping")
    B("lit", "light * clamp((battery_V - 2.2) / 0.5, 0, 1)", "the LED lights the display while L is held", kind="lag", tau=0.03)
    B("current_uA", "1.5 + 10000 * lit + 3000 * beep", "supply current", est=True)
    B("used_mAh", "current_uA / 1000 / 3600", "charge integral", kind="ode", src=False)
    B("battery_V", "3.0 - 0.15 * lit - 0.3 * used_mAh / 90", "voltage drop under the LED, slow discharge of the CR2016", est=True)
    for i, d in (("big_a", "left pair of the big row"), ("big_b", "middle pair of the big row"), ("big_c", "small pair"), ("date_n", "date"), ("sv", "stopwatch time shown"), ("word", "letters: 0-6 SU to SA, 7 AL, 9 ST, -1 blank")):
        S(i, 0, "s" if i == "sv" else "", "display: " + d + ("" if i in ("sv", "word") else " (-1 blank)"))
    S("pm_on", 0, "bool", "display: PM mark")
    digits(L, ("d1", "d2", "d3", "d4", "d5", "d6", "w1", "w2"))
    h = lambda v: f"({v} if fmt24 > 0.5 else ({v} + 11) % 12 + 1)"                       # noqa: E731
    cal = f"({m3} and set_f > 3.5)"
    for i, d in (("mi", "minutes of the time"), ("se", "seconds of the time"), ("alh", "hour of the alarm, 24 h"), ("alm", "minutes of the alarm"), ("hr", "hour now")):
        S(i, 0, "", "display: " + d)
    B("mi", "floor(clock_s / 60) % 60", "minutes", src=False)
    B("se", "floor(clock_s) % 60", "seconds", src=False)
    B("alh", "floor(al_m / 60)", "hour of the alarm", src=False)
    B("alm", "al_m % 60", "minutes of the alarm", src=False)
    B("hr", h("floor(clock_s / 3600)"), "the hour in the chosen format")
    B("bl", "1 if (set_f > 0.5 and idle_s % 1 > 0.5) else 0", "the selected digits flash (once a second: est.)")
    B("sv", "sp_s if sp_on > 0.5 else sw_s", "split or running time")
    B("big_a", f"-1 if (bl > 0.5 and (({m3} and ({F(2)} or {F(4)})) or ({m1} and {F(1)}))) else (floor(sv / 60) if {m2} else ({h('floor(al_m / 60)')} if {m1} else (month if {cal} else {h('floor(clock_s / 3600)')})))", "hours (stopwatch: minutes; setting the calendar: month)")
    B("big_b", f"-1 if ({cal} or (bl > 0.5 and (({m3} and {F(3)}) or ({m1} and {F(2)})))) else (floor(sv) % 60 if {m2} else (al_m % 60 if {m1} else floor(clock_s / 60) % 60))", "minutes (stopwatch: seconds)")
    B("big_c", f"-1 if ({m1} or {cal} or (bl > 0.5 and {m3} and {F(1)})) else (floor(sv * 100 + 0.001) % 100 if {m2} else floor(clock_s) % 60)", "seconds (stopwatch: 1/100 s)")
    B("date_n", f"-1 if ({m1} or {m2} or (bl > 0.5 and {F(5)})) else day", "date")
    B("word", f"7 if {m1} else (9 if {m2} else (-1 if (bl > 0.5 and {F(6)}) else wday))", "day of the week, or the mode: AL, ST")
    B("pm_on", f"1 if (fmt24 < 0.5 and ((({m0} or {m3}) and not {cal} and clock_s >= 43200) or ({m1} and al_m >= 720))) else 0", "afternoon in the 12-hour format")
    L.split("big_a", "d1", "d2", m2, "the hours")
    L.split("big_b", "d3", "d4", "0 < 1", "the minutes")
    L.split("big_c", "d5", "d6", "0 < 1", "the seconds")
    L.split("date_n", "w1", "w2", "1 < 0", "the date")
    for s, c in (("d1", "h1"), ("d2", "h2"), ("d3", "m1"), ("d4", "m2"), ("d5", "s1"), ("d6", "s2"), ("w1", "w1"), ("w2", "w2")):
        L.digit(s, c)
    L.letters()
    for t, s, x in (("wave", "alarm_on", "x"), ("bell", "sig_on", "x"), ("pm", "pm_on", "x"), ("h24", "fmt24", f"1 if (x > 0.5 and not {m2} and not {cal}) else 0"),
                    ("lap", "sp_on", f"1 if (x > 0.5 and {m2}) else 0"), ("colon", "mode_idx", f"0 if {cal} else 1")):
        L.e(s, "lcd_" + t, x)
    L.e("lit", "lcd", "x", "emissive", color="#e8f070", nits=25)
    L.e("lit", "led", "x", "emissive", color="#f0e860", nits=400)
    ctl = {"light": "L. Lights the display while held. Alarm: set the hour, the minutes, done. Stopwatch: split time, or back to zero. While digits flash: the next digits. Stops the alarm",
           "mode": "C. Timekeeping, daily alarm (AL), stopwatch (ST), time and calendar setting",
           "alarm_btn": "A. Timekeeping: 12 or 24 hours. Alarm: alarm and hourly signal on or off; hold 1.5 s to hear it. Stopwatch: start and stop. While digits flash: one more (held, it runs fast)"}
    return L, ctl
