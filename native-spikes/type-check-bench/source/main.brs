' ============================================================================
' hsbench: type-check helper optimization benchmark
' Compares OLD (main @ 05ca379) vs NEW (claude/friendly-hodgkin-f05c2f @ 605616d)
' implementations of the hs_bridge_core.brs type helpers, plus alternative
' strategies (AA int-map lookup, string-eq chain, single getInterface floor).
'
' Output CSV markers on the 8085 console:
'   TYPE,<probe>,<type(v)>                       runtime type of each probe value
'   RESULT,<group>,<variant>,<probe>,<usPerOp>   raw µs per op (best of 3 reps)
'   BASELINE,<usPerOp>                            empty-fn dispatch cost
'   EQUIV,<group>,<probe>,<old>,<new>,<OK|DIFF|OLDCRASH>
'   BENCH_DONE,EQUIV_DIFFS,<n>,OLD_CRASHES,<n>
' ============================================================================

sub Main()
    screen = createObject("roSGScreen")
    port = createObject("roMessagePort")
    screen.setMessagePort(port)
    screen.createScene("BenchScene")
    screen.show()

    setupMaps()
    m.out = []
    print "BENCH_START"
    runBench()
    ' telnet captures get kicked by other clients mid-run, so all CSV lines are
    ' buffered and dumped in quick bursts — any surviving window catches a full copy
    for d = 1 to 3
        print "DUMP_START," + d.toStr()
        for each l in m.out
            print l
        end for
        print "DUMP_END," + d.toStr()
        sleep(4000)
    end for
    print "BENCH_EXIT"
    wait(3000, port)
end sub

sub emit(line as string)
    m.out.push(line)
end sub

' ---------------------------------------------------------------------------
' lookup maps: OLD = exactly as shipped on main; NEW = worktree version
' ---------------------------------------------------------------------------
sub setupMaps()
    ' main's __hs_primitiveTypes (no roIntrinsicDouble / Boolean entries)
    m.oldPrim = {
        "roNumber": 1, "roString": 2, "roFloat": 1, "roInt": 1, "roDouble": 1,
        "String": 2, "roBoolean": 3, "boolean": 3, "Integer": 1, "roInteger": 1,
        "Float": 1, "Double": 1, "roInvalid": 4, "Invalid": 4,
        "roLongInteger": 1, "LongInteger": 1
    }
    ' worktree's __hs_primitiveTypes (adds roIntrinsicDouble:1, Boolean:3)
    m.newPrim = {
        "roNumber": 1, "roString": 2, "roFloat": 1, "roInt": 1, "roDouble": 1,
        "String": 2, "roBoolean": 3, "boolean": 3, "Integer": 1, "roInteger": 1,
        "Float": 1, "Double": 1, "roInvalid": 4, "Invalid": 4,
        "roLongInteger": 1, "LongInteger": 1,
        "roIntrinsicDouble": 1, "Boolean": 3
    }
    ' main's string-valued __hs_typeMap (used by old hs_truthy)
    m.oldTypeMap = {
        "<uninitialized>": "undefined", "array": "object", "roArray": "object",
        "roAssociativeArray": "object", "String": "string", "string": "string",
        "roString": "string", "roFloat": "number", "Float": "number",
        "Integer": "number", "roInt": "number", "LongInteger": "number",
        "roLongInteger": "number", "Double": "number", "roDouble": "number",
        "rointeger": "number", "roBoolean": "boolean", "roboolean": "boolean",
        "boolean": "boolean", "roFunction": "function", "Invalid": "undefined",
        "roInvalid": "undefined", "roSGNode": "node"
    }
end sub

' ---------------------------------------------------------------------------
' probe values — covers intrinsic, parseJson-boxed, and node-field-boxed
' ---------------------------------------------------------------------------
function buildProbes() as object
    probes = []
    probes.push({ name: "int", v: 1 })
    probes.push({ name: "intZero", v: 0 })
    probes.push({ name: "float", v: 1.5 })
    probes.push({ name: "double", v: 1.5# })
    probes.push({ name: "long", v: 9876543210& })
    probes.push({ name: "str", v: "hello" })
    probes.push({ name: "strNum", v: "42" })
    probes.push({ name: "strEmpty", v: "" })
    probes.push({ name: "bool", v: true })
    probes.push({ name: "boolFalse", v: false })
    probes.push({ name: "inv", v: invalid })
    probes.push({ name: "aa", v: {} })
    probes.push({ name: "arr", v: [] })

    j = parseJson("{""i"": 1, ""f"": 1.5, ""z"": 0.0}")
    probes.push({ name: "jsonInt", v: j.i })
    probes.push({ name: "jsonFloat", v: j.f })
    probes.push({ name: "jsonZero", v: j.z })

    node = createObject("roSGNode", "ContentNode")
    node.addFields({ bi: 1, bf: 1.5, bs: "x", bb: true })
    probes.push({ name: "nodeInt", v: node.bi })
    probes.push({ name: "nodeFloat", v: node.bf })
    probes.push({ name: "nodeStr", v: node.bs })
    probes.push({ name: "nodeBool", v: node.bb })

    for each p in probes
        emit("TYPE," + p.name + "," + type(p.v))
    end for
    return probes
end function

' ---------------------------------------------------------------------------
' timing harness: fn passed as function-typed arg so all variants share
' identical dispatch overhead. best-of-3 reps, µs/op.
' ---------------------------------------------------------------------------
function timeIt(fn as function, v as dynamic, iters as integer) as float
    ts = createObject("roTimespan")
    best = 3600000
    for rep = 1 to 3
        ts.mark()
        for i = 1 to iters
            fn(v)
        end for
        t = ts.totalMilliseconds()
        if t < best then best = t
    end for
    return (best * 1000.0) / iters
end function

function bench_baseline(value as dynamic) as boolean
    return false
end function

' ============================ isNumber =====================================
' OLD (main): chained getInterface x4
function old_isNumber(value as dynamic) as boolean
    return (getInterface(value, "ifFloat") <> invalid or getInterface(value, "ifInt") <> invalid or getInterface(value, "ifDouble") <> invalid) or getInterface(value, "ifLongInt") <> invalid
end function

' NEW (worktree): single instr against boxed type-name list
function new_isNumber(value as dynamic) as boolean
    return instr(1, "roInteger roFloat roDouble roLongInteger roIntrinsicDouble", type(value)) > 0
end function

' ALT: AA int-map lookup
function map_isNumber(value as dynamic) as boolean
    return m.newPrim[type(value)] = 1
end function

' ALT: string equality chain (early exit on common types)
function eq_isNumber(value as dynamic) as boolean
    t = type(value)
    return t = "Integer" or t = "roInteger" or t = "Float" or t = "roFloat" or t = "Double" or t = "roDouble" or t = "LongInteger" or t = "roLongInteger" or t = "roIntrinsicDouble"
end function

' FLOOR reference: single getInterface (NOT equivalent — only matches ints)
function floor_singleGetIf(value as dynamic) as boolean
    return getInterface(value, "ifInt") <> invalid
end function

' ============================ isInteger ====================================
function old_isInteger(value as dynamic) as boolean
    return getInterface(value, "ifInt") <> invalid
end function

function new_isInteger(value as dynamic) as boolean
    return instr(1, "roInteger roLongInteger", type(value)) > 0
end function

' ============================ isDouble =====================================
function old_isDouble(value as dynamic) as boolean
    return getInterface(value, "ifDouble") <> invalid
end function

function new_isDouble(value as dynamic) as boolean
    return instr(1, "roDouble roIntrinsicDouble", type(value)) > 0
end function

' ============================ isBoolean ====================================
function old_isBoolean(value as dynamic) as boolean
    return getInterface(value, "ifBoolean") <> invalid
end function

function new_isBoolean(value as dynamic) as boolean
    return instr(1, "roBoolean", type(value)) > 0
end function

' ============================ isLong =======================================
' OLD (main): BROKEN — bare getInterface in boolean `or` (missing <> invalid).
' Only safe to call when the first term short-circuits (LongInteger values).
function old_isLong(value as dynamic) as boolean
    return (getInterface(value, "ifLongInt") <> invalid or getInterface(value, "ifDouble") or getInterface(value, "ifDouble") <> invalid or getInterface(value, "ifInt") <> invalid)
end function

function new_isLong(value as dynamic) as boolean
    t = type(value)
    return t = "LongInteger" or t = "roLongInteger"
end function

' ============================ truthy =======================================
function old_truthy(value as dynamic) as boolean
    if value = invalid then return false
    t = m.oldTypeMap[type(value)]
    if t = "string" then return value <> "" and value <> "NaN"
    if t = "number" then return value <> 0
    if t = "boolean" then return value
    return value <> invalid
end function

function new_truthy(value as dynamic) as boolean
    if value = invalid then return false
    t = m.newPrim[type(value)]
    if t = 1 then return value <> 0
    if t = 2 then return value <> "" and value <> "NaN"
    if t = 3 then return value
    return true
end function

' ============================ Number =======================================
function old_Number(value as dynamic) as dynamic
    valueType = type(value)
    if valueType = "<uninitialized>"
        return 0
    else if value = invalid
        return 0
    else if getInterface(value, "ifFloat") <> invalid
        return value
    else if getInterface(value, "ifInt") <> invalid
        return value
    else if getInterface(value, "ifDouble") <> invalid
        return value
    else if getInterface(value, "ifLongInt") <> invalid
        return value
    else if getInterface(value, "ifString") <> invalid
        if hs_isNumericString(value)
            if instr(0, value, ".") > 0
                return value.toFloat()
            else
                return value.toInt()
            end if
        else if value.trim() = ""
            return 0
        else
            return "NaN"
        end if
    else if getInterface(value, "ifBoolean") <> invalid
        if value
            return 1
        else
            return 0
        end if
    end if
    return invalid
end function

function new_Number(value as dynamic) as dynamic
    valueType = type(value)
    if valueType = "<uninitialized>"
        return 0
    else if value = invalid
        return 0
    end if
    p = m.newPrim[valueType]
    if p = 1
        return value
    else if p = 2 or getInterface(value, "ifString") <> invalid
        if hs_isNumericString(value)
            if instr(0, value, ".") > 0
                return value.toFloat()
            else
                return value.toInt()
            end if
        else if value.trim() = ""
            return 0
        else
            return "NaN"
        end if
    else if p = 3 or getInterface(value, "ifBoolean") <> invalid
        if value
            return 1
        else
            return 0
        end if
    else if getInterface(value, "ifFloat") <> invalid or getInterface(value, "ifInt") <> invalid or getInterface(value, "ifDouble") <> invalid or getInterface(value, "ifLongInt") <> invalid
        return value
    end if
    return invalid
end function

' ======================== numberToString ===================================
function old_numberToString(value as dynamic) as string
    valueType = type(value)
    if valueType = "Integer" or valueType = "roInteger" or valueType = "rointeger" or valueType = "roInt" or valueType = "LongInteger" or valueType = "roLongInteger"
        return value.toStr().trim()
    end if
    return str(value).trim()
end function

function new_numberToString(value as dynamic) as string
    if instr(1, "roInteger roLongInteger", type(value)) > 0
        return value.toStr().trim()
    end if
    return str(value).trim()
end function

' ==================== shared deps (identical in both) ======================
function hs_isString(value as dynamic) as boolean
    t = type(value)
    return t = "roString" or t = "String" or getInterface(value, "ifString") <> invalid
end function

function hs_isNumericString(str as dynamic) as boolean
    if not hs_isString(str)
        return false
    end if
    s = str.trim()
    if s = "" then return false
    sign = left(s, 1)
    if sign = "+" or sign = "-" then
        s = mid(s, 2)
        if s = "" then return false
    end if
    if len(s) >= 3 and left(s, 2) = "0x" or left(s, 2) = "0X" then
        return true ' full hex validation irrelevant for bench probes
    end if
    for i = 1 to len(s)
        ch = mid(s, i, 1)
        if (ch < "0" or ch > "9") and ch <> "." then return false
    end for
    return true
end function

' ---------------------------------------------------------------------------
' driver
' ---------------------------------------------------------------------------
' true-Double flavors never appear via AA-stored literals or simple parseJson —
' manufacture them explicitly and validate the roDouble/roIntrinsicDouble paths
sub flavorReport(iters as integer)
    d = 1.5#
    emit("FLAVOR,localDoubleLiteral," + type(d))
    aa = { v: d }
    emit("FLAVOR,aaRoundtrip," + type(aa.v))
    arr = [d]
    emit("FLAVOR,arrRoundtrip," + type(arr[0]))
    o = createObject("roDouble")
    o.setDouble(1.5)
    emit("FLAVOR,roDoubleObj," + type(o))
    j = parseJson("{""big"": 1.7976931348623157e308, ""prec"": 0.12345678901234567}")
    emit("FLAVOR,jsonBig," + type(j.big))
    emit("FLAVOR,jsonPrec," + type(j.prec))
    n = createObject("roSGNode", "ContentNode")
    n.addFields({ bd: d })
    emit("FLAVOR,nodeDouble," + type(n.bd))

    dblChk("localDbl", d)
    dblChk("roDoubleObj", o)
    dblChk("jsonBig", j.big)
    dblChk("jsonPrec", j.prec)
    dblChk("nodeDouble", n.bd)

    ' flatness check on true doubles for the headline variants
    emit("RESULT,isNumber,old_getIfChain,trueDbl," + str(timeIt(old_isNumber, d, iters)).trim())
    emit("RESULT,isNumber,new_instr,trueDbl," + str(timeIt(new_isNumber, d, iters)).trim())
    emit("RESULT,isNumber,old_getIfChain,roDblObj," + str(timeIt(old_isNumber, o, iters)).trim())
    emit("RESULT,isNumber,new_instr,roDblObj," + str(timeIt(new_isNumber, o, iters)).trim())
    emit("RESULT,isDouble,old_getIf,trueDbl," + str(timeIt(old_isDouble, d, iters)).trim())
    emit("RESULT,isDouble,new_instr,trueDbl," + str(timeIt(new_isDouble, d, iters)).trim())
end sub

sub dblChk(name as string, v as dynamic)
    emit("DBLCHK," + name + "," + type(v) + ",isNumber_old=" + fmtB(old_isNumber(v)) + ",isNumber_new=" + fmtB(new_isNumber(v)) + ",isDouble_old=" + fmtB(old_isDouble(v)) + ",isDouble_new=" + fmtB(new_isDouble(v)) + ",isLong_new=" + fmtB(new_isLong(v)) + ",truthy_new=" + fmtB(new_truthy(v)))
end sub

function fmtB(b as boolean) as string
    if b then return "T"
    return "F"
end function

sub runBench()
    probes = buildProbes()
    flavorReport(50000)
    byName = {}
    for each p in probes
        byName[p.name] = p
    end for
    iters = 50000

    baselineUs = timeIt(bench_baseline, 1, iters)
    emit("BASELINE," + str(baselineUs).trim())

    ' ---- perf: group, variants, probe subset ----
    print "PROGRESS,isNumber"
    perfProbes = ["int", "double", "long", "jsonFloat", "nodeInt", "str", "aa", "inv"]
    runGroup("isNumber", [
        { n: "old_getIfChain", f: old_isNumber },
        { n: "new_instr", f: new_isNumber },
        { n: "alt_aaIntMap", f: map_isNumber },
        { n: "alt_eqChain", f: eq_isNumber },
        { n: "floor_singleGetIf", f: floor_singleGetIf }
    ], perfProbes, byName, iters)

    print "PROGRESS,isInteger"
    runGroup("isInteger", [
        { n: "old_getIf", f: old_isInteger },
        { n: "new_instr", f: new_isInteger }
    ], ["int", "long", "nodeInt", "float", "str"], byName, iters)

    print "PROGRESS,isBoolean"
    runGroup("isBoolean", [
        { n: "old_getIf", f: old_isBoolean },
        { n: "new_instr", f: new_isBoolean }
    ], ["bool", "nodeBool", "int", "str"], byName, iters)

    print "PROGRESS,isLong"
    ' old_isLong only benched on `long` — every other probe crashes it
    runGroup("isLong", [{ n: "old_getIf_BROKEN", f: old_isLong }], ["long"], byName, iters)
    runGroup("isLong", [{ n: "new_eqCompare", f: new_isLong }], ["long", "int", "double", "str"], byName, iters)

    print "PROGRESS,truthy"
    truthyProbes = ["int", "intZero", "str", "strEmpty", "bool", "inv", "aa", "jsonFloat", "nodeInt"]
    runGroup("truthy", [
        { n: "old_strMap", f: old_truthy },
        { n: "new_intMap", f: new_truthy }
    ], truthyProbes, byName, iters)

    print "PROGRESS,Number"
    numberProbes = ["int", "double", "long", "strNum", "strEmpty", "bool", "inv", "jsonFloat", "nodeInt"]
    runGroup("Number", [
        { n: "old_getIfChain", f: old_Number },
        { n: "new_intMapFastPath", f: new_Number }
    ], numberProbes, byName, iters)

    print "PROGRESS,numberToString"
    runGroup("numberToString", [
        { n: "old_eqChain", f: old_numberToString },
        { n: "new_instr", f: new_numberToString }
    ], ["int", "long", "float", "double", "nodeInt"], byName, iters)

    ' ---- equivalence: old vs new across ALL probes ----
    print "PROGRESS,equivalence"
    diffs = 0
    crashes = 0
    groups = [
        { g: "isNumber", oldF: old_isNumber, newF: new_isNumber },
        { g: "isInteger", oldF: old_isInteger, newF: new_isInteger },
        { g: "isBoolean", oldF: old_isBoolean, newF: new_isBoolean },
        { g: "isLong", oldF: old_isLong, newF: new_isLong },
        { g: "truthy", oldF: old_truthy, newF: new_truthy },
        { g: "Number", oldF: old_Number, newF: new_Number }
    ]
    for each grp in groups
        ' copy to locals: calling grp.oldF(x) directly would rebind m to grp
        ' inside the callee, breaking the m.oldTypeMap/m.newPrim lookups
        oldFn = grp.oldF
        newFn = grp.newF
        for each p in probes
            oldR = "?"
            newR = "?"
            crashed = false
            try
                oldR = formatJson([oldFn(p.v)])
            catch e
                oldR = "CRASH"
                crashed = true
            end try
            try
                newR = formatJson([newFn(p.v)])
            catch e
                newR = "NEWCRASH"
            end try
            status = "OK"
            if crashed
                status = "OLDCRASH"
                crashes = crashes + 1
            else if oldR <> newR
                status = "DIFF"
                diffs = diffs + 1
            end if
            emit("EQUIV," + grp.g + "," + p.name + "," + oldR + "," + newR + "," + status)
        end for
    end for
    ' numberToString equivalence: number probes only (old crashes on non-num too)
    for each pn in ["int", "long", "float", "double", "jsonInt", "jsonFloat", "nodeInt", "nodeFloat"]
        p = byName[pn]
        oldR = old_numberToString(p.v)
        newR = new_numberToString(p.v)
        status = "OK"
        if oldR <> newR
            status = "DIFF"
            diffs = diffs + 1
        end if
        emit("EQUIV,numberToString," + p.name + "," + oldR + "," + newR + "," + status)
    end for

    emit("BENCH_DONE,EQUIV_DIFFS," + diffs.toStr() + ",OLD_CRASHES," + crashes.toStr())
end sub

sub runGroup(group as string, variants as object, probeNames as object, byName as object, iters as integer)
    for each variant in variants
        for each pn in probeNames
            p = byName[pn]
            us = timeIt(variant.f, p.v, iters)
            emit("RESULT," + group + "," + variant.n + "," + p.name + "," + str(us).trim())
        end for
    end for
end sub
