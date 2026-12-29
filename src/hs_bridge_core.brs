' SPDX-License-Identifier: 0BSD
'+++++++++++++++++++++++++++++++++++++++++++++++++++++++++++++
'++ init
'+++++++++++++++++++++++++++++++++++++++++++++++++++++++++++++

function hs_core_init()
    ? "INITIALIZING HS CORE"
    m.funcId = 0
    m.__hs_container = {}
    ' registry/runtime compatibility marker for code libraries (hs_registerReflectionData)
    m.__hs_core_abi = 2
    m.__hs_receiverSources = []
    m.__hs_receiverMethods = invalid
    m.__hs_receiverPointers = []
    m.__hs_receiverCursor = 0
    m.__hs_receiverKinds = []
    m.__hs_receiverMiss = {}
    m.__hs_receiverClasses = {}
    m.__hs_receiverFields = {}

    m.__hs_deviceInfo = CreateObject("roDeviceInfo")

    m.__hs_sharedDateTime = CreateObject("roDateTime")
    'DISABLED UNTIL OS 15 is released
    m.__hs_roUtils = hs_createRoUtils()

    m.__hs_console_group_depth = 0
    m.__hs_console_counts = {}

    ' bs:disable-next-line
    if hs_isFunction(hs_getReflectionData)
        ' bs:disable-next-line
        data = hs_getReflectionData() 'virtual file provided later
        m.__hs_class_registry = data.hierarchy
        m.__hs_class_constructors = data.constructors
        if data.enums <> invalid
            m.__hs_enums = data.enums
        else
            m.__hs_enums = {}
        end if
        m.__hs_modules = data.modules
        if data.receiverMethods <> invalid
            m.__hs_receiverSources.push(data.receiverMethods)
            m.__hs_receiverMethods = {}
        end if
    else
        m.__hs_class_registry = {}
        m.__hs_class_constructors = {}
        m.__hs_enums = {}
        m.__hs_modules = {}
    end if


    ' bs:disable-next-line
    if hs_isFunction(hs_getBuildData)
        ' bs:disable-next-line
        m.__hs_bridge_data = hs_getBuildData()
        ? "Got build data from hs_getBuildData()"
    else
        ? "Using fallback build data"
        m.__hs_bridge_data = {
            "rootProjectPath": "",
            "sourcePath": "src",
            "isDev": false
        }
    end if
    m.__hs_is_dev = (m.__hs_bridge_data <> invalid and m.__hs_bridge_data.isDev = true)
    hs_closure_pool_init()

    hs_createTypeMap()
    ' brs-engine returns "" for boxed strings even when Roku joins them correctly.
    m.__hs_joinsBoxedStrings = ([box("x")].join("") = "x")
    hs_createHosannaFieldMaps()
    m.__hs_nodeFieldObservers = {}
    m.__hs_nodeFieldPortObservers = {}
end function

' Push-style metadata registration for CODE LIBRARIES: a library built with
' libraryMode "code" calls this from <lib>_hs_lib_init() to merge its
' reflection payload (hierarchy/constructors/modules/enums) into this scope's
' registries. Idempotent per libName. Library module names are lib-prefixed,
' so module keys cannot collide; duplicate CLASS keys are first-wins with a
' console warning (use "path,ClassName" lookups to disambiguate).
function hs_registerReflectionData(libName as string, data as dynamic) as boolean
    if m.__hs_class_registry = invalid
        hs_core_init()
    end if
    if m.__hs_libs_registered = invalid then m.__hs_libs_registered = {}
    if m.__hs_libs_registered[libName] = true then return true
    if m.__hs_core_abi = invalid or m.__hs_core_abi < 1
        ? "[hs_registerReflectionData] WARNING: core ABI missing or too old for library "; libName
    end if
    if m.__hs_class_registry = invalid then m.__hs_class_registry = {}
    if m.__hs_class_constructors = invalid then m.__hs_class_constructors = {}
    if m.__hs_modules = invalid then m.__hs_modules = {}
    if m.__hs_enums = invalid then m.__hs_enums = {}
    if data.hierarchy <> invalid
        for each key in data.hierarchy
            if m.__hs_class_registry[key] = invalid
                m.__hs_class_registry[key] = data.hierarchy[key]
            end if
        end for
    end if
    if data.constructors <> invalid
        for each key in data.constructors
            if m.__hs_class_constructors[key] = invalid
                m.__hs_class_constructors[key] = data.constructors[key]
            else
                ? "[hs_registerReflectionData] duplicate class key '"; key; "' from library "; libName; " - keeping existing (use path,ClassName lookups to disambiguate)"
            end if
        end for
    end if
    if data.modules <> invalid
        for each key in data.modules
            if m.__hs_modules[key] = invalid
                m.__hs_modules[key] = data.modules[key]
            end if
        end for
    end if
    if data.enums <> invalid
        for each key in data.enums
            if m.__hs_enums[key] = invalid
                m.__hs_enums[key] = data.enums[key]
            end if
        end for
    end if
    if data.receiverMethods <> invalid
        m.__hs_receiverSources.push(data.receiverMethods)
        m.__hs_receiverMiss = {}
        if m.__hs_receiverMethods = invalid then m.__hs_receiverMethods = {}
    end if
    m.__hs_libs_registered[libName] = true
    return true
end function

' Lazy init: single roDateTime + timer label map for console.time / timeEnd / timeLog (not per-call).
function hs_console_perf_ensure()
    if m.__hs_perf_dt = invalid
        m.__hs_perf_dt = CreateObject("roDateTime")
    end if
    if m.__hs_perf_timers = invalid
        m.__hs_perf_timers = {}
    end if
end function

' Wall-clock sample as epoch ms (LongInteger). Mark() updates this component to "now" so AsMillisecondsLong() is current.
' Each label's start time is stored as a number in m.__hs_perf_timers — not a handle into this object — so later Mark()
' calls for other labels or for timeEnd do not change those stored values (unlike one shared roTimespan, which is a single stopwatch).
function hs_perf_now_ms() as dynamic
    m.__hs_perf_dt.Mark()
    return m.__hs_perf_dt.AsMillisecondsLong()
end function

function hs_createHosannaFieldMaps()
    ' Create the maps for the hosanna fields
    m.__hs_hosannaFieldMap = {
        x: true,
        y: true,
        width: true,
        height: true,
        visible: true,
        includeInLayout: true,
        translation: true,
        opacity: true,
        clippingRect: true,
        scale: true,
        rotation: true,
        scaleRotateCenter: true,
    }
end function

function hs_createRoUtils()
    utils = CreateObject("roUtils")
    if utils = invalid
        ? "Using roUtils polyfill"
        utils = {
            IsSameObject: function(a as dynamic, b as dynamic) as boolean
                if a = invalid or b = invalid then return false
                t1 = type(a)
                t2 = type(b)
                if t1 <> t2 then return false
                if t1 = "roSGNode"
                    return a.isSameNode(b)
                else if t1 = "roAssociativeArray"
                    firstKey = invalid
                    for each k in a
                        firstKey = k
                        exit for
                    end for
                    if firstKey <> invalid
                        origA = a[firstKey]
                        origB = b[firstKey]
                        sentinel = "__hs_id_probe_1__"
                        if (type(origB) = "roString" or type(origB) = "String") and origB = sentinel
                            sentinel = "__hs_id_probe_2__"
                        end if
                        a[firstKey] = sentinel
                        afterB = b[firstKey]
                        same = (type(afterB) = "roString" or type(afterB) = "String") and afterB = sentinel
                        a[firstKey] = origA
                        return same
                    else
                        for each k in b
                            return false
                        end for
                        probeKey = "__hs_id_probe_key__"
                        sentinel = "__hs_id_probe_1__"
                        a[probeKey] = sentinel
                        afterB = b[probeKey]
                        same = (type(afterB) = "roString" or type(afterB) = "String") and afterB = sentinel
                        a.delete(probeKey)
                        return same
                    end if
                else if t1 = "roArray"
                    c1 = a.count()
                    if c1 <> b.count() then return false
                    if c1 > 0
                        origA = a[0]
                        origB = b[0]
                        sentinel = "__hs_id_probe_1__"
                        if (type(origB) = "roString" or type(origB) = "String") and origB = sentinel
                            sentinel = "__hs_id_probe_2__"
                        end if
                        a[0] = sentinel
                        afterB = b[0]
                        same = (type(afterB) = "roString" or type(afterB) = "String") and afterB = sentinel
                        a[0] = origA
                        return same
                    else
                        a.push("__hs_id_probe__")
                        same = (b.count() = 1)
                        if a.count() = 1 then a.pop()
                        return same
                    end if
                else if t1 = "roList"
                    c1 = a.count()
                    if c1 <> b.count() then return false
                    a.push("__hs_id_probe__")
                    same = (b.count() = c1 + 1)
                    if a.count() = c1 + 1 then a.pop()
                    return same
                end if
                return false
            end function
        }
    end if
    return utils
end function

function hs_createTypeMap()
    'fast lookup
    'number 1
    'string 2
    'boolean 3
    'invalid 4
    m.__hs_primitiveTypes = {
        "roNumber": 1,
        "roString": 2,
        "roFloat": 1,
        "roInt": 1,
        "roDouble": 1,
        "String": 2,
        "roBoolean": 3,
        "boolean": 3,
        "Integer": 1,
        "roInteger": 1,
        "Float": 1,
        "Double": 1,
        "roInvalid": 4,
        "Invalid": 4,
        "roLongInteger": 1,
        "LongInteger": 1,
        "roIntrinsicDouble": 1,
        "Boolean": 3,
    }

    m.__hs_typeMap = {
        "<uninitialized>": "undefined",
        "array": "object",
        "roArray": "object",
        "roAssociativeArray": "object",
        "String": "string",
        "string": "string",
        "roString": "string",
        "roFloat": "number",
        "Float": "number",
        "Integer": "number",
        "roInt": "number",
        "LongInteger": "number",
        "roLongInteger": "number",
        "Double": "number",
        "roDouble": "number",
        "roIntrinsicDouble": "number",
        "rointeger": "number",
        "roBoolean": "boolean",
        "roboolean": "boolean",
        "boolean": "boolean",
        "roFunction": "function",
        "Invalid": "undefined",
        "roInvalid": "undefined"
        "roSGNode": "node"
    }
end function

function hs_SetDefaultStyleJson(config as dynamic)
    m.__hs_defaultJsonConfig = config
end function

function hs_GetDefaultStyleJson()
    return m.__hs_defaultJsonConfig
end function

function hs_SetAsyncManagerGeneratedInfo(info as dynamic)
    m.__hs_asyncManagerGenratedInfo = info
end function

function hs_GetAsyncManagerGeneratedInfo()
    return m.__hs_asyncManagerGenratedInfo
end function

'+++++++++++++++++++++++++++++++++++++++++++++++++++++++++++++
'++ JS support functions
'+++++++++++++++++++++++++++++++++++++++++++++++++++++++++++++

function hs_number_isSafeInteger(value) as boolean
    ' Check if value is an integer (roInt or roFloat with no decimal part)
    if hs_isNumber(value)
        ' Check if value is within the safe integer range: [-2^53 + 1, 2^53 - 1]
        return value >= -9007199254740991 and value <= 9007199254740991
    end if
    return false
end function

' Number.isNaN: returns true only when value is exactly NaN (no coercion).
' BrightScript has no NaN; we use the string "NaN" (from hs_Number) as our NaN representation.
function hs_number_isNaN(value as dynamic) as boolean
    return hs_isString(value) and value = "NaN"
end function

function hs_number_toFixed(value as dynamic, digits = 0 as dynamic) as dynamic
    ' Optional chaining support
    if value = invalid then return invalid

    ' Type coercion and validation
    if not hs_isNumber(value) and not hs_isBoolean(value) and not hs_isString(value)
        return "NaN"
    end if
    num = hs_Number(value)
    if hs_isNaN(num) then return "NaN"

    ' Normalize and validate digits per JS (0..100)
    if digits = invalid then digits = 0
    d = int(digits)
    ' ? "[toFixed] value:", value, " digits:", d
    if d < 0 or d > 100 then
        throw hs_error("RangeError: toFixed() digits argument must be between 0 and 100")
    end if

    ' Handle negative sign
    negative = num < 0
    x = Abs(num)

    ' Extract integer part
    integerPart = Int(x)
    frac = x - integerPart
    integerStr = str(integerPart).trim()
    ' ? "[toFixed] integerPart:", integerPart, " frac:", frac

    if d = 0 then
        ' Round to 0 digits using next fractional digit per spec
        if frac >= 0.5 then
            integerPart = integerPart + 1
            integerStr = str(integerPart).trim()
        end if
        if negative and integerStr <> "0" then return "-" + integerStr
        return integerStr
    end if

    if d <= 18 then
        ' ? "[toFixed] path: <=18"
        ' Build fractional digits iteratively (standard path)
        digitsArr = []
        for i = 0 to d - 1
            frac = frac * 10
            digit = Int(frac)
            if digit < 0 then digit = 0
            if digit > 9 then digit = 9
            digitsArr.push(str(digit).trim())
            frac = frac - digit
            if frac < 0 then frac = 0
        end for

        ' Rounding: look at the next digit
        nextDigit = Int(frac * 10)
        ' ? "[toFixed] nextDigit:", nextDigit
        if nextDigit >= 5 then
            ' increment last digit with carry
            carry = 1
            for i = digitsArr.count() - 1 to 0 step -1
                v = val(digitsArr[i]) + carry
                if v >= 10 then
                    digitsArr[i] = "0"
                    carry = 1
                else
                    digitsArr[i] = str(v).trim()
                    carry = 0
                    exit for
                end if
            end for
            if carry = 1
                integerPart = integerPart + 1
                integerStr = str(integerPart).trim()
            end if
        end if

        fractionalStr = ""
        for each ch in digitsArr
            fractionalStr = fractionalStr + ch
        end for

        if negative and integerStr <> "0" then
            return "-" + integerStr + "." + fractionalStr
        else
            return integerStr + "." + fractionalStr
        end if
    else
        ' ? "[toFixed] path: >18"
        ' High-precision path (>18): use decimal digit extraction and zero-pad
        ' Use long counters to avoid float drift in loops where possible
        digitsArr = []
        for i& = 0 to d - 1
            frac = frac * 10
            digit = Int(frac)
            if digit < 0 then digit = 0
            if digit > 9 then digit = 9
            digitsArr.push(str(digit).trim())
            frac = frac - digit
            if frac < 0 then frac = 0
            if i& < 5 or i& = d - 1 then ? "[toFixed] HP dig[", i&, "]:", digit, " frac:", frac
        end for

        ' For consistency, do not propagate binary-tail rounding here; just concatenate
        fractionalStr = ""
        for each ch in digitsArr
            fractionalStr = fractionalStr + ch
        end for
        ' ? "[toFixed] HP fractionalStr (first 32):", Left(fractionalStr, 32)

        if negative and integerStr <> "0" then
            return "-" + integerStr + "." + fractionalStr
        else
            return integerStr + "." + fractionalStr
        end if
    end if
end function

' Converts a value to a BrightScript number matching JS Number(value) semantics.
' Precision limits on Roku (ifStringOps only provides 32-bit ToInt and ToFloat):
' - Decimal integer strings within signed 32-bit range return Integer.
' - Wider decimal integer strings up to signed 64-bit max (covers all JS safe integers,
'   +/-9007199254740991) return LongInteger with exact integer precision.
' - Decimal integer strings beyond signed 64-bit max fall back to Double (IEEE-754 53-bit).
' - Decimal fractional and exponent strings use value.toFloat() (32-bit single-precision Float).
function hs_Number(value)
    valueType = type(value)
    if valueType = "<uninitialized>"
        return 0
    else if value = invalid
        return 0
    end if
    ' fast path: one int-code lookup covers all intrinsic + boxed primitives;
    ' getInterface fallbacks below only run for exotic boxed types (e.g. roPath)
    p = m.__hs_primitiveTypes[valueType]
    if p = 1
        return value
    else if p = 2 or getInterface(value, "ifString") <> invalid
        if hs_isNumericString(value)
            trimmed = value.trim()
            if instr(1, trimmed, ".") > 0
                return value.toFloat()
            end if
            isNegative = false
            firstChar = left(trimmed, 1)
            if firstChar = "-" or firstChar = "+"
                isNegative = (firstChar = "-")
                trimmed = mid(trimmed, 2)
            end if
            ' Non-decimal prefixed strings (0x/0o/0b) keep existing toInt() fallback;
            ' scientific notation (e.g. "1e5") uses toFloat() so Roku does not stop at "e".
            if len(trimmed) >= 2 and left(trimmed, 1) = "0"
                prefixChar = mid(trimmed, 2, 1)
                if prefixChar = "x" or prefixChar = "X" or prefixChar = "o" or prefixChar = "O" or prefixChar = "b" or prefixChar = "B"
                    return value.toInt()
                end if
            end if
            if instr(1, trimmed, "e") > 0 or instr(1, trimmed, "E") > 0
                return value.toFloat()
            end if
            ' Strip leading zeros before checking 32-bit / 64-bit decimal digit bounds
            digitLen = len(trimmed)
            startIdx = 1
            while startIdx <= digitLen and mid(trimmed, startIdx, 1) = "0"
                startIdx = startIdx + 1
            end while
            if startIdx > digitLen
                return 0
            end if
            if startIdx > 1
                trimmed = mid(trimmed, startIdx)
                digitLen = len(trimmed)
            end if
            if digitLen < 10
                if isNegative
                    negStr = "-" + trimmed
                    return negStr.toInt()
                end if
                return trimmed.toInt()
            else if digitLen = 10
                if isNegative
                    if trimmed <= "2147483648"
                        negStr = "-" + trimmed
                        return negStr.toInt()
                    end if
                else if trimmed <= "2147483647"
                    return trimmed.toInt()
                end if
            end if
            ' Beyond signed 32-bit Integer: accumulate exact 64-bit LongInteger up to INT64_MAX
            ' (covers the full JavaScript safe integer range +/-9007199254740991).
            if digitLen < 19 or (digitLen = 19 and trimmed <= "9223372036854775807")
                longAcc& = 0&
                for i = 1 to digitLen
                    longAcc& = longAcc& * 10& + (asc(mid(trimmed, i, 1)) - 48)
                end for
                if isNegative
                    return 0& - longAcc&
                end if
                return longAcc&
            end if
            ' Beyond signed 64-bit LongInteger: accumulate as IEEE-754 Double.
            doubleAcc# = 0#
            for i = 1 to digitLen
                doubleAcc# = doubleAcc# * 10# + (asc(mid(trimmed, i, 1)) - 48)
            end for
            if isNegative
                return 0# - doubleAcc#
            end if
            return doubleAcc#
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
end function

function hs_remainder(left as dynamic, right as dynamic) as dynamic
    ' Avoid floating-point quotient rounding for nonnegative int32 arithmetic.
    ' MOD can narrow long integers. Keep wider types and coercions on the general path.
    leftType = type(left)
    rightType = type(right)
    if leftType = "Integer" and rightType = "Integer"
        if left >= 0 and right > 0 then return left mod right
    else if (leftType = "Double" or leftType = "Integer") and (rightType = "Double" or rightType = "Integer")
        ' Large decimal literals can arrive as Double even inside the int32 range.
        if left >= 0 and left <= 2147483647# and right > 0 and right <= 2147483647#
            ' Keep Double precision for arithmetic that consumes the remainder.
            if left = int(left) and right = int(right) then return (int(left) mod int(right)) + 0#
        end if
    end if

    l = hs_Number(left)
    r = hs_Number(right)
    if hs_isString(l) and l = "NaN" then return "NaN"
    if hs_isString(r) and r = "NaN" then return "NaN"
    if r = 0 then return "NaN"

    quotient = l / r
    sign = 1
    if quotient < 0 then sign = -1
    truncatedQuotient = Int(Abs(quotient)) * sign
    return l - truncatedQuotient * r
end function

' Boolean(value) / hs_Boolean(value) - JS-compatible truthiness (objects/arrays are truthy).
' Alias for hs_truthy; BrightScript is case-insensitive so hs_boolean = hs_Boolean.
function hs_boolean(value)
    return hs_truthy(value)
end function

function hs_string(value)
    return hs_toString(value, invalid, false)
end function

' ES Symbol(description) is not available on Roku; transpiler maps to this helper returning a string.
function hs_symbol(description = invalid as dynamic) as string
    if description = invalid then return ""
    return hs_toString(description)
end function

function hs_array_toString(value)
    return hs_toString(value)
end function

function hs_numberToString(value as dynamic) as string
    ' matches Integer/roInt/roInteger/LongInteger/roLongInteger via substrings
    if instr(1, "roInteger roLongInteger", type(value)) > 0
        return value.toStr().trim()
    end if
    return str(value).trim()
end function

function hs_jsString(value)
    valueType = type(value)
    if valueType = "Integer" then return value.toStr().trim()
    if valueType = "roAssociativeArray" then return "[object Object]"
    kind = m.__hs_typeMap[valueType]
    if kind = "number" then return hs_numberToString(value)
    if kind = "string" then return value
    if kind = "boolean" then return value.toStr()
    if kind = "undefined" then return "undefined"
    return hs_toString(value)
end function

function hs_toStringNumeric(value)
    ' A type hint does not guarantee a native number. Preserve sentinel strings
    ' and use the same type map and decimal formatter as hs_toString.
    kind = m.__hs_typeMap[type(value)]
    if kind = "number" then return hs_numberToString(value)
    if kind = "string" then return value
    if kind = "undefined" then return "null"
    return hs_toString(value)
end function

function hs_toStringText(value)
    t = type(value)
    if t = "roString" or t = "String" then return value
    if t = "Invalid" or t = "roInvalid" then return "null"
    return hs_toString(value)
end function

' Only arrays start a traversal. Primitive formatting needs no cycle tracking.
' Recursive calls carry the visited objects, nesting depth and diagnostic path.
function hs_toString(value, radix = invalid, isOptionalCall = false, visited = invalid, depth = 0, path = "")
    valueType = type(value)
    jsType = m.__hs_typeMap[valueType]

    if jsType = "string" then return value
    if jsType = "undefined"
        if isOptionalCall
            return invalid
        else
            return "null"
        end if
    else if jsType = "number"
        ' Handle radix if present and value is numeric
        if radix <> invalid
            radixInt = int(radix)
            if radixInt = 16
                return ucase(hs_toHex(value))
            else if radixInt = 2
                return hs_toBinary(value)
            else if radixInt = 8
                return hs_toOctal(value)
            else
                ' fallback to base-10 string
                return hs_numberToString(value)
            end if
        else
            return hs_numberToString(value)
        end if
    else if jsType = "boolean"
        return value.toStr()
    else if jsType = "object"
        ' JavaScript toString() behavior:
        ' - Objects return "[object Object]"
        ' - Arrays return comma-separated values (e.g., "1,2,3")
        ' Only do deep serialization if we're in a recursive call (depth > 0)
        ' This allows JSON.stringify-like behavior when needed, but matches JS toString() for top-level

        if getInterface(value, "ifArray") <> invalid
            ' Arrays: return comma-separated values like JavaScript (no brackets)
            if depth = 0
                ' Top-level array: return comma-separated like JS
                ' Each element uses toString() (objects return "[object Object]")
                ' But we still need to track visited objects to prevent circular refs
                visited = [value]
                result = ""
                index = 0
                for each item in value
                    ' Check if item is the same array (circular reference)
                    isCircularItem = false
                    if getInterface(item, "ifArray") <> invalid
                        for each visitedObj in visited
                            if m.__hs_roUtils.IsSameObject(item, visitedObj)
                                isCircularItem = true
                                exit for
                            end if
                        end for
                    end if

                    if isCircularItem
                        itemStr = "[Circular]"
                    else
                        ' Call toString on each item (which will return "[object Object]" for objects)
                        itemStr = hs_toString(item, invalid, false, visited, 1, "[" + str(index).trim() + "]")
                    end if

                    if result <> ""
                        result = result + "," + itemStr
                    else
                        result = itemStr
                    end if
                    index = index + 1
                end for
                visited.pop()
                return result
            else
                ' Nested array: still do deep serialization for nested structures
                ' Check for circular reference
                isCircular = false
                for each visitedObj in visited
                    if m.__hs_roUtils.IsSameObject(value, visitedObj)
                        isCircular = true
                        exit for
                    end if
                end for

                ' Fallback heuristic for polyfill
                if not isCircular and depth > 10 and path <> ""
                    lastDot = 0
                    lastBracket = 0
                    pathLen = Len(path)
                    for i = pathLen to 1 step -1
                        char = Mid(path, i, 1)
                        if char = "." and lastDot = 0 then lastDot = i
                        if char = "[" and lastBracket = 0 then lastBracket = i
                        if lastDot > 0 and lastBracket > 0 then exit for
                    end for

                    if lastDot > 0 or lastBracket > 0
                        lastPos = lastDot
                        if lastBracket > lastDot then lastPos = lastBracket
                        if lastPos > 0
                            lastSegment = Mid(path, lastPos)
                            segmentCount = 0
                            searchPos = 1
                            while searchPos <= pathLen
                                foundPos = Instr(searchPos, path, lastSegment)
                                if foundPos = 0 then exit while
                                segmentCount = segmentCount + 1
                                searchPos = foundPos + Len(lastSegment)
                            end while
                            if segmentCount >= 3
                                isCircular = true
                            end if
                        end if
                    end if
                end if

                if isCircular
                    if path <> ""
                        return "[Circular: " + path + "]"
                    else
                        return "[Circular]"
                    end if
                end if

                if depth >= 50
                    if path <> ""
                        return "[MaxDepth: " + path + "]"
                    else
                        return "[MaxDepth]"
                    end if
                end if

                visited.push(value)
                result = ""
                index = 0
                for each item in value
                    itemPath = path
                    indexStr = str(index).trim()
                    if itemPath <> ""
                        itemPath = itemPath + "[" + indexStr + "]"
                    else
                        itemPath = "[" + indexStr + "]"
                    end if
                    itemStr = hs_toString(item, invalid, false, visited, depth + 1, itemPath)
                    result = result + itemStr + ", "
                    index = index + 1
                end for
                if visited.count() > 0
                    visited.pop()
                end if
                if result <> ""
                    return "[" + Left(result, Len(result) - 2) + "]"
                else
                    return "[]"
                end if
            end if
        else if getInterface(value, "ifAssociativeArray") <> invalid
            ' Objects: return "[object Object]" like JavaScript (unless nested)
            if depth = 0
                ' Top-level object: return "[object Object]" like JS
                return "[object Object]"
            else
                ' Nested object: do deep serialization for nested structures
                ' Check for circular reference
                isCircular = false
                for each visitedObj in visited
                    if m.__hs_roUtils.IsSameObject(value, visitedObj)
                        isCircular = true
                        exit for
                    end if
                end for

                ' Fallback heuristic for polyfill
                if not isCircular and depth > 10 and path <> ""
                    lastDot = 0
                    lastBracket = 0
                    pathLen = Len(path)
                    for i = pathLen to 1 step -1
                        char = Mid(path, i, 1)
                        if char = "." and lastDot = 0 then lastDot = i
                        if char = "[" and lastBracket = 0 then lastBracket = i
                        if lastDot > 0 and lastBracket > 0 then exit for
                    end for

                    if lastDot > 0 or lastBracket > 0
                        lastPos = lastDot
                        if lastBracket > lastDot then lastPos = lastBracket
                        if lastPos > 0
                            lastSegment = Mid(path, lastPos)
                            segmentCount = 0
                            searchPos = 1
                            while searchPos <= pathLen
                                foundPos = Instr(searchPos, path, lastSegment)
                                if foundPos = 0 then exit while
                                segmentCount = segmentCount + 1
                                searchPos = foundPos + Len(lastSegment)
                            end while
                            if segmentCount >= 3
                                isCircular = true
                            end if
                        end if
                    end if
                end if

                if isCircular
                    if path <> ""
                        return "[Circular: " + path + "]"
                    else
                        return "[Circular]"
                    end if
                end if

                if depth >= 50
                    if path <> ""
                        return "[MaxDepth: " + path + "]"
                    else
                        return "[MaxDepth]"
                    end if
                end if

                visited.push(value)
                result = ""
                for each key in value
                    keyPath = path
                    keyStr = ""
                    keyType = type(key)
                    if keyType = "roString" or keyType = "String"
                        keyStr = key
                    else if keyType = "roInt" or keyType = "roFloat" or keyType = "roDouble" or keyType = "roLongInt"
                        keyStr = str(key).trim()
                    else if keyType = "roBoolean"
                        keyStr = key.toStr()
                    else
                        keyStr = "<key>"
                    end if
                    if keyPath <> ""
                        keyPath = keyPath + "." + keyStr
                    else
                        keyPath = keyStr
                    end if
                    itemStr = hs_toString(value[key], invalid, false, visited, depth + 1, keyPath)
                    result = result + keyStr + " : " + itemStr + ", "
                end for
                if visited.count() > 0
                    visited.pop()
                end if
                if result <> ""
                    return "{ " + Left(result, Len(result) - 2) + " }"
                else
                    return "{}"
                end if
            end if
        end if
    end if

    ' unknown type fallback
    return "<" + valueType + ">"
end function

' Convert to hex string (without 0x prefix)
function hs_toHex(num as dynamic) as string
    hexStr = ""
    n = num
    while n > 0
        remainder = n mod 16
        hexChar = Mid("0123456789abcdef", remainder + 1, 1)
        hexStr = hexChar + hexStr
        n = Int(n / 16)
    end while
    if hexStr = ""
        return "0"
    else
        return hexStr
    end if
end function

' Convert to binary string
function hs_toBinary(num as dynamic) as string
    binStr = ""
    n = num
    while n > 0
        binStr = str(n mod 2) + binStr
        n = Int(n / 2)
    end while
    if binStr = ""
        return "0"
    else
        return binStr
    end if
end function

' Convert to octal string
function hs_toOctal(num as dynamic) as string
    octStr = ""
    n = num
    while n > 0
        octStr = str(n mod 8) + octStr
        n = Int(n / 8)
    end while
    if octStr = ""
        return "0"
    else
        return octStr
    end if
end function

'
' Return consequent if consequent is not invalid, otherwise return alternate
'
function hs_coalesce(consequent, alternate)
    if consequent <> invalid then
        return consequent
    else
        return alternate
    end if
end function

function hs_safeKey(key as dynamic, target as dynamic) as dynamic
    if type(target) = "roArray" or type(target) = "roList"
        ' Array-like: coerce to integer
        return hs_number(key)
    else if type(target) = "roAssociativeArray"
        ' Object-like: coerce to string
        return hs_toString(key)
    else
        ' Fallback: try string first, as it's more common for unknown types
        return hs_toString(key)
    end if
end function

function hs_read_view_key(target, key)
    if target.decoratedObservables <> invalid and target.decoratedObservables.doesExist(key)
        return target.getField(key)
    end if
    return target[key]
end function

function hs_read_interface_field(target, key, optionalReceiver = false)
    if optionalReceiver and target = invalid then return invalid
    if type(target) = "roAssociativeArray"
        reader = "__hs_read_" + key
        if target.doesExist(reader)
            if hs_isBoolean(target[reader]) then return target.getField(key)
            return target[reader]()
        end if
    end if
    return target[key]
end function

sub hs_write_interface_field(target, key, value)
    if type(target) = "roAssociativeArray" and target.doesExist("__hs_read_" + key)
        if hs_isBoolean(target["__hs_read_" + key])
            writer = target["__hs_write_" + key]
            if writer = invalid then writer = "setField"
            target[writer](key, value)
            return
        end if
        setter = "__hs_write_" + key
        if target.doesExist(setter)
            target[setter](value)
            return
        end if
    end if
    target[key] = value
end sub

function hs_update_interface_field(target, key, operation, prefix, wrapAsLong = false)
    original = hs_read_interface_field(target, key)
    updated = hs_value_operation(original, operation)
    if wrapAsLong then updated = hs_makeLong(updated)
    hs_write_interface_field(target, key, updated)
    if prefix then return updated
    return original
end function

'
' Safely get a value from an object, which the transpiler think could be a
' hsObservbale, view field with a state, a getter or setter
function hs_safe_get(target as dynamic, key as dynamic) as dynamic

    if target = invalid
        return invalid
    end if

    if target["get_" + key] <> invalid
        'This supports getters
        return target["get_" + key]()
    end if

    if target.getField <> invalid
        'This supports observables and @stateful fields
        return target.getField(key)
    end if

    if target["__isViewStruct"] = true and target.state <> invalid
        'ViewStruct: id and other fields live in state
        return target.state[key]
    end if

    ' In this case we assume it's a regular object
    return target[key]
end function

function hs_safe_set(target as dynamic, key as dynamic, value as dynamic) as dynamic

    if target = invalid
        return invalid
    end if

    if target.setLayoutField <> invalid and m.__hs_hosannaFieldMap.doesExist(key)
        return target.setLayoutField(key, value)
    end if

    if target["set_" + key] <> invalid
        'This supports setters
        return target["set_" + key](value)
    end if

    if target.setField <> invalid
        'This supports observables and @stateful fields
        return target.setField(key, value)
    end if

    ' In this case we assume it's a regular object
    target[key] = value
end function

function hs_forceArray(value as dynamic)
    if type(value) = "roArray"
        return value
    else if hs_isString(value)
        return value.split("")
    else
        return [value]
    end if
end function

function hs_value_operation(value, operation)
    if operation = "++"
        return value + 1
    else if operation = "--"
        return value - 1
    end if
end function

function hs_value_object_prefix(target, field, operation, wrapAsLong = false, readCaseInsensitive = false)
    if readCaseInsensitive
        value = target.LookupCI(field) ' Match dotted reads for case-preserving data writes
    else
        value = target[field]
    end if
    if operation = "++"
        value = value + 1
    else if operation = "--"
        value = value - 1
    end if
    if wrapAsLong then value = hs_makeLong(value)
    target[field] = value ' Store incremented value
    return value ' Return updated value (prefix behavior)
end function

function hs_value_object_postfix(target, field, operation, wrapAsLong = false, readCaseInsensitive = false)
    if readCaseInsensitive
        original = target.LookupCI(field) ' Match dotted reads for case-preserving data writes
    else
        original = target[field]
    end if
    if operation = "++"
        value = original + 1
    else if operation = "--"
        value = original - 1
    end if
    if wrapAsLong then value = hs_makeLong(value)
    target[field] = value
    return original ' Return the original value (postfix behavior)
end function

function hs_value_static_member_prefix(moduleName, className, fieldName, operation, hasGetter = false)
    ' Read current value via getter (if exists) or direct member access
    module = hs_getModuleByName(moduleName)
    if module = invalid
        throw hs_error("ReferenceError: Module '" + moduleName + "' not found")
    end if
    if hasGetter
        original = module.__hs_getStaticMember(className, fieldName + ".get", true)
    else
        original = module.__hs_getStaticMember(className, fieldName)
    end if
    ' Compute new value
    if operation = "++"
        newValue = original + 1
    else if operation = "--"
        newValue = original - 1
    end if
    ' Set new value via setter
    module.__hs_setStaticMember(className, fieldName + ".set", newValue, invalid, true)
    return newValue ' Return updated value (prefix behavior)
end function

function hs_value_static_member_postfix(moduleName, className, fieldName, operation, hasGetter = false)
    ' Read current value via getter (if exists) or direct member access
    module = hs_getModuleByName(moduleName)
    if module = invalid
        throw hs_error("ReferenceError: Module '" + moduleName + "' not found")
    end if
    if hasGetter
        original = module.__hs_getStaticMember(className, fieldName + ".get", true)
    else
        original = module.__hs_getStaticMember(className, fieldName)
    end if
    ' Compute new value
    if operation = "++"
        newValue = original + 1
    else if operation = "--"
        newValue = original - 1
    end if
    ' Set new value via setter
    module.__hs_setStaticMember(className, fieldName + ".set", newValue, invalid, true)
    return original ' Return the original value (postfix behavior)
end function

'+++++++++++++++++++++++++++++++++++++++++++++++++++++++++++++
'++ Type support function
'+++++++++++++++++++++++++++++++++++++++++++++++++++++++++++++

function hs_typeof(value as dynamic) as string
    t = type(value)

    if t = "roAssociativeArray"
        if value.__hsClosure <> invalid then
            return "function"
        end if
        return "object"
    end if

    result = m.__hs_typeMap[t]
    if result = invalid
        return lcase(t)
    else
        return result
    end if
end function

function hs_isUndefined(value as dynamic) as boolean
    return type(value) = "<uninitialized>"
end function

function hs_isSubType(value as dynamic, subType as string) as boolean
    return type(value) = "roSGNode" and value.subType() = subType
end function

function hs_isInvalid(value as dynamic) as boolean
    return value = invalid
end function

function hs_isArray(value as dynamic) as boolean
    return getInterface(value, "ifArray") <> invalid
end function

function hs_isAACompatible(value as dynamic) as boolean
    return getInterface(value, "ifAssociativeArray") <> invalid
end function

function hs_isString(value as dynamic) as boolean
    t = type(value)
    return t = "roString" or t = "String" or getInterface(value, "ifString") <> invalid
end function

function hs_isBoolean(value as dynamic) as boolean
    ' "Boolean" matches as a substring of "roBoolean", covering both flavors
    return instr(1, "roBoolean", type(value)) > 0
end function

function hs_isFunction(value as dynamic) as boolean
    return type(value) = "Function" or type(value) = "roFunction"
end function

function hs_isInteger(value as dynamic) as boolean
    ' includes LongInteger: JS Number.isInteger is true for any integer-valued
    ' number, and the transpiler emits LongInteger for large int literals
    return instr(1, "roInteger roLongInteger", type(value)) > 0
end function

function hs_isDouble(value as dynamic) as boolean
    return instr(1, "roDouble roIntrinsicDouble", type(value)) > 0
end function

' Single instr against the boxed type names: the unboxed names ("Integer",
' "Float", "Double", "LongInteger") all match as substrings of the boxed ones,
' so one search covers both flavors. Measured ~2-4x faster than the previous
' chained getInterface calls on device (Roku Ultra 4850X, fw 15.2.4).
function hs_isNumber(value as dynamic) as boolean
    return instr(1, "roInteger roFloat roDouble roLongInteger roIntrinsicDouble", type(value)) > 0
end function

function hs_isNaN(value as dynamic) as boolean
    if value = invalid
        return true
    end if
    if hs_isNumber(value) or hs_isBoolean(value)
        return false
    else if hs_isString(value)
        ' Check if the string is numeric
        return not hs_isNumericString(value)
    else if hs_isArray(value)
        if value.count() = 1
            return hs_isNaN(value[0])
        end if
        return value.count() <> 0
    else
        return true
    end if
end function

function hs_isNumericString(str as dynamic) as boolean
    if not hs_isString(str)
        return false
    end if
    s = str.trim()
    if s = "" then return false ' Empty string is not numeric

    ' Optional sign
    sign = left(s, 1)
    if sign = "+" or sign = "-" then
        s = mid(s, 2)
        if s = "" then return false
    end if

    ' Handle non-decimal prefixes: 0x (hex), 0o (octal), 0b (binary)
    if len(s) >= 3 and left(s, 2) = "0x" or left(s, 2) = "0X" then
        digits = mid(s, 3)
        if digits = "" then return false
        for i = 1 to len(digits)
            ch = mid(digits, i, 1)
            if (ch < "0" or ch > "9") and (ch < "a" or ch > "f") and (ch < "A" or ch > "F") then
                return false
            end if
        end for
        return true
    else if len(s) >= 3 and (left(s, 2) = "0o" or left(s, 2) = "0O") then
        digits = mid(s, 3)
        if digits = "" then return false
        for i = 1 to len(digits)
            ch = mid(digits, i, 1)
            if ch < "0" or ch > "7" then return false
        end for
        return true
    else if len(s) >= 3 and (left(s, 2) = "0b" or left(s, 2) = "0B") then
        digits = mid(s, 3)
        if digits = "" then return false
        for i = 1 to len(digits)
            ch = mid(digits, i, 1)
            if ch <> "0" and ch <> "1" then return false
        end for
        return true
    end if

    ' Decimal number: allow leading zeros, optional fraction and exponent
    hasDigit = false
    hasDot = false
    hasExp = false
    i = 1
    while i <= len(s)
        ch = mid(s, i, 1)
        if ch >= "0" and ch <= "9" then
            hasDigit = true
            i = i + 1
        else if ch = "." then
            if hasDot or hasExp then return false
            hasDot = true
            i = i + 1
        else if ch = "e" or ch = "E" then
            if hasExp or not hasDigit then return false
            hasExp = true
            i = i + 1
            if i <= len(s) then
                ch2 = mid(s, i, 1)
                if ch2 = "+" or ch2 = "-" then
                    i = i + 1
                end if
            end if
            ' require at least one digit after exponent
            if i > len(s) then return false
            if mid(s, i, 1) < "0" or mid(s, i, 1) > "9" then return false
        else
            return false
        end if
    end while
    return hasDigit
end function


function hs_isFinite(value as dynamic) as boolean
    return hs_isNumber(value) or hs_isBoolean(value) or hs_isNumericString(value)
end function

function hs_number_isFinite(value as dynamic) as boolean
    return hs_isNumber(value)
end function

function hs_parseInt(value as dynamic, radix = 10 as dynamic) as dynamic
    if hs_isString(value)
        s = value.trim()
        if s = "" then return invalid
        sign = left(s, 1)
        negative = false
        if sign = "+" or sign = "-" then
            negative = (sign = "-")
            s = mid(s, 2)
        end if

        base = radix
        if base = 10 or base = invalid then
            ' Detect base from prefix if provided
            if len(s) >= 2 and (left(s, 2) = "0x" or left(s, 2) = "0X") then
                base = 16
                s = mid(s, 3)
            else if len(s) >= 2 and (left(s, 2) = "0o" or left(s, 2) = "0O") then
                base = 8
                s = mid(s, 3)
            else if len(s) >= 2 and (left(s, 2) = "0b" or left(s, 2) = "0B") then
                base = 2
                s = mid(s, 3)
            else
                base = 10
                ' Truncate at first non-digit for base 10 (stop at dot or letters)
                i = 1
                while i <= len(s)
                    ch = mid(s, i, 1)
                    if ch < "0" or ch > "9" then
                        exit while
                    end if
                    i = i + 1
                end while
                s = left(s, i - 1)
            end if
        end if

        if s = "" then return invalid

        if base = 10 then
            signStr = ""
            if negative then signStr = "-"
            v = Val(signStr + s)
        else
            signStr = ""
            if negative then signStr = "-"
            v = Val(signStr + s, base)
        end if
        return v
    else
        return hs_Number(value)
    end if
end function

function hs_parseFloat(value as dynamic) as dynamic
    if hs_isString(value)
        s = value.trim()
        if s = "" then return invalid
        ' Parse leading numeric portion (allow one dot and optional exponent with optional sign)
        i = 1
        hasDot = false
        if left(s, 1) = "+" or left(s, 1) = "-" then i = 2
        while i <= len(s)
            ch = mid(s, i, 1)
            if ch >= "0" and ch <= "9" then
                i = i + 1
            else if ch = "." and not hasDot then
                hasDot = true
                i = i + 1
            else if (ch = "e" or ch = "E") then
                ' Look ahead for exponent: optional sign then at least one digit
                j = i + 1
                if j <= len(s) then
                    ch2 = mid(s, j, 1)
                    if ch2 = "+" or ch2 = "-" then j = j + 1
                end if
                if j <= len(s) and mid(s, j, 1) >= "0" and mid(s, j, 1) <= "9" then
                    ' consume exponent digits
                    i = j + 1
                    while i <= len(s) and mid(s, i, 1) >= "0" and mid(s, i, 1) <= "9"
                        i = i + 1
                    end while
                end if
                exit while ' stop after exponent block (whether valid or not)
            else
                exit while
            end if
        end while
        numPart = left(s, i - 1)
        if numPart = "" or numPart = "+" or numPart = "-" then return invalid
        return Val(numPart)
    else
        return hs_Number(value)
    end if
end function

function hs_isFloat(value as dynamic) as boolean
    return instr(1, "roFloat", type(value)) > 0
end function

function hs_isLong(value as dynamic) as boolean
    ' explicit compares, not instr: "Integer" is a substring of "roLongInteger"
    ' so the instr trick would wrongly match plain ints here.
    ' previous version had a missing "<> invalid" on a getInterface call, which
    ' crashed with a type mismatch when handed a Double; it also wrongly
    ' matched Integer and Double values
    t = type(value)
    return t = "LongInteger" or t = "roLongInteger"
end function

function hs_isClass(value as dynamic) as boolean
    return hs_isAACompatible(value) and hs_isString(value.__classname)
end function

function hs_makeLong(v as dynamic) as dynamic
    a& = v
    return a&
end function

'+++++++++++++++++++++++++++++++++++++++++++++++++++++++++++++
'++ Functions
'+++++++++++++++++++++++++++++++++++++++++++++++++++++++++++++

' Invokes target[name] regardless of whether the member is a transpiled
' closure object (hs_function_create result, marked __hsClosure) or a plain
' BrightScript method on a class instance. Used for calls to interface
' function-typed properties, whose runtime value can be either shape.
' Indexed member call target[name](...) binds m = target for plain methods.
function hs_callable_invoke(target as dynamic, name as string, args as dynamic, variadicIndex = -1 as integer) as dynamic
    f = target[name]
    if type(f) = "roAssociativeArray"
        if f.__hsClosure = true
            return hs_closure_call(f, invalid, args)
        end if
    end if
    if variadicIndex >= 0
        fixedArgs = hs_array_slice(args, 0, variadicIndex)
        fixedArgs.push(hs_array_slice(args, variadicIndex))
        args = fixedArgs
    end if
    count = args.count()
    if count = 0 then return target[name]()
    if count = 1 then return target[name](args[0])
    if count = 2 then return target[name](args[0], args[1])
    if count = 3 then return target[name](args[0], args[1], args[2])
    if count = 4 then return target[name](args[0], args[1], args[2], args[3])
    if count = 5 then return target[name](args[0], args[1], args[2], args[3], args[4])
    if count = 6 then return target[name](args[0], args[1], args[2], args[3], args[4], args[5])
    if count = 7 then return target[name](args[0], args[1], args[2], args[3], args[4], args[5], args[6])
    if count = 8 then return target[name](args[0], args[1], args[2], args[3], args[4], args[5], args[6], args[7])
    print "[hs_callable_invoke] too many arguments (" count ") for " name
    return invalid
end function

function hs_receiver_restore(target, key, previous, empty, value)
    if empty then target.Delete(key) else target[key] = previous
    return value
end function

function hs_receiver_target(owner)
    if hs_isFunction(owner.__hsBorrow) and owner.__hsBorrow = hs_receiver_invoke then return owner.receiver
    return owner
end function

function hs_receiver_register(id, kinds, methods)
    m.__hs_receiverClasses[id] = methods
    if m.__hs_receiverMethods = invalid then m.__hs_receiverMethods = {}
    m.__hs_receiverPointers.append(methods)
    m.__hs_receiverKinds.append(kinds)
    m.__hs_receiverMiss = {}
    return methods
end function

function hs_receiver_resolve(fn, token)
    if instr(1, token, "Function: __hs") = 1
        for each loadMethods in m.__hs_receiverSources
            for each method in loadMethods(token)
                m.__hs_receiverMethods[method.toStr()] = method
            end for
        end for
        if m.__hs_receiverMethods[token] = fn then return fn
    end if
    methods = m.__hs_receiverPointers
    kinds = m.__hs_receiverKinds
    functions = m.__hs_receiverMethods
    fields = m.__hs_receiverFields
    start = m.__hs_receiverCursor
    limitPos = methods.count()
    if start < limitPos
        if limitPos > start + 128 then limitPos = start + 128
        for j = start to limitPos - 1
            found = methods[j]
            name = found.toStr()
            functions[name] = found
            field = kinds[j]
            if type(field) = "String" or type(field) = "roString" then fields[name] = field else fields.Delete(name)
        end for
        m.__hs_receiverCursor = limitPos
        if functions[token] = fn then return fn
    end if
    if functions[token] <> invalid then limitPos = 0
    for i = limitPos to methods.count() - 1
        if methods[i] = fn
            kind = kinds[i]
            if hs_isString(kind) then fields[token] = kind else fields.Delete(token)
            functions[token] = fn
            return fn
        end if
    end for
    if functions[token] = invalid
        if m.__hs_receiverMiss.count() >= 64 then m.__hs_receiverMiss.clear()
        m.__hs_receiverMiss[token] = true
    end if
    return invalid
end function

function hs_receiver_extract(owner, name, mode = 0)
    fn = owner[name]
    if not hs_isFunction(fn) then return fn
    return hs_closure_pool_acquire(fn, owner, invalid, invalid, false, mode)
end function

function hs_receiver_invoke(fn, target, args, variadicIndex = -1)
    if m.__hs_receiverMethods <> invalid
        token = fn.toStr()
        method = m.__hs_receiverMethods[token]
        if method <> fn and (method <> invalid or m.__hs_receiverMiss[token] = invalid) then method = hs_receiver_resolve(fn, token)
        if method = fn
            field = m.__hs_receiverFields[token]
            if field <> invalid
                if field = "" then return fn()
                return target[field]
            end if
            if instr(1, token, "Function: __hsn") = 1 then return fn()
            callSite = { invoke: fn, receiver: target, __hsBorrow: hs_receiver_invoke }
            if instr(1, token, "Function: __hso") <> 1 then return callSite.invoke(true)
            if args.count() = 0 and variadicIndex < 0 then return callSite.invoke()
        end if
    end if
    if variadicIndex >= 0
        fixedArgs = hs_array_slice(args, 0, variadicIndex)
        fixedArgs.push(hs_array_slice(args, variadicIndex))
        args = fixedArgs
    end if
    count = args.count()
    if count > 8 then return invalid
    if count = 0
        for each field in target
            member = target[field]
            kind = type(member)
            if (kind = "Function" or kind = "roFunction") and member = fn then return target[field]()
        end for
        if hs_strict_equal(m, target) then return fn()
        throw "Cannot borrow a zero-argument BrightScript method. Call it on its owner, pass the receiver explicitly, or rebuild the library and host with the same compiler."
    end if
    key = "__hsCall"
    empty = true
    for each field in target
        key = field
        empty = false
        exit for
    end for
    previous = target[key]
    target[key] = fn
    if count = 1 then return target[key](hs_receiver_restore(target, key, previous, empty, args[0]))
    if count = 2 then return target[key](hs_receiver_restore(target, key, previous, empty, args[0]), args[1])
    if count = 3 then return target[key](hs_receiver_restore(target, key, previous, empty, args[0]), args[1], args[2])
    if count = 4 then return target[key](hs_receiver_restore(target, key, previous, empty, args[0]), args[1], args[2], args[3])
    if count = 5 then return target[key](hs_receiver_restore(target, key, previous, empty, args[0]), args[1], args[2], args[3], args[4])
    if count = 6 then return target[key](hs_receiver_restore(target, key, previous, empty, args[0]), args[1], args[2], args[3], args[4], args[5])
    if count = 7 then return target[key](hs_receiver_restore(target, key, previous, empty, args[0]), args[1], args[2], args[3], args[4], args[5], args[6])
    if count = 8 then return target[key](hs_receiver_restore(target, key, previous, empty, args[0]), args[1], args[2], args[3], args[4], args[5], args[6], args[7])
end function

' Optional-chaining variant: returns invalid when the target or the member is
' invalid (obj?.prop(...), obj.prop?.(...)).
function hs_callable_invoke_optional(target as dynamic, name as string, args as dynamic, variadicIndex = -1 as integer) as dynamic
    if target = invalid then return invalid
    f = target[name]
    if f = invalid then return invalid
    return hs_callable_invoke(target, name, args, variadicIndex)
end function

' Consumes an expression result in statement position without creating an unused local temporary.
sub hs_discard(value as dynamic)
    if value = invalid then return
end sub

' Invokes a named property call on a dynamically typed receiver (such as `any`).
' Dispatches transpiled closure records (`__hsClosure = true`) on roAssociativeArray
' receivers through hs_closure_call. Falls back to `fallback(target, args)` so
' native Roku components (roSGNode, roArray, roAssociativeArray built-ins) and
' plain BrightScript methods keep direct dot-syntax dispatch and their receiver.
function hs_dynamic_invoke(target as dynamic, name as string, args as dynamic, fallback as dynamic) as dynamic
    if type(target) = "roAssociativeArray"
        f = target[name]
        if type(f) = "roAssociativeArray" and f.__hsClosure = true
            return hs_closure_call(f, invalid, args)
        end if
    end if
    if fallback <> invalid
        if args = invalid then return fallback(target)
        return fallback(target, args)
    end if
    return hs_callable_invoke(target, name, args)
end function

' Optional-chaining variant of hs_dynamic_invoke.
function hs_dynamic_invoke_optional(target as dynamic, name as string, args as dynamic, fallback as dynamic, checkMember = false as boolean) as dynamic
    if target = invalid then return invalid
    if type(target) = "roAssociativeArray"
        f = target[name]
        if type(f) = "roAssociativeArray" and f.__hsClosure = true
            return hs_closure_call(f, invalid, args)
        end if
        if checkMember and f = invalid then return invalid
    end if
    if fallback <> invalid
        if args = invalid then return fallback(target)
        return fallback(target, args)
    end if
    return hs_callable_invoke_optional(target, name, args)
end function

' Computed-key variant for `target[key](args)` on dynamically typed receivers.
function hs_dynamic_invoke_indexed(target as dynamic, key as dynamic, args as dynamic, fallback as dynamic, isOptional = false as boolean, checkMember = false as boolean) as dynamic
    if isOptional and target = invalid then return invalid
    t = type(target)
    if (t = "roAssociativeArray" and hs_isString(key)) or (t = "roArray" and hs_isInteger(key))
        f = target[key]
        if type(f) = "roAssociativeArray" and f.__hsClosure = true
            return hs_closure_call(f, invalid, args)
        end if
        if checkMember and f = invalid then return invalid
    end if
    if fallback <> invalid
        if args = invalid then return fallback(target, key)
        return fallback(target, key, args)
    end if
    if t = "roArray" and hs_isInteger(key)
        return hs_closure_call(target[key], invalid, args)
    end if
    if isOptional
        return hs_callable_invoke_optional(target, key, args)
    end if
    return hs_callable_invoke(target, key, args)
end function

'+++++++++++++++++++++++++++++++++++++++++++++++++++++++++++++
'++ Slim closure & scope shells + capped global pool
'+++++++++++++++++++++++++++++++++++++++++++++++++++++++++++++

sub hs_closure_pool_init()
    m.__hs_closurePoolCap = 256
    m.__hs_scopePoolCap = 256
    m.__hs_closurePool = []
    m.__hs_closurePoolHead = 0
    m.__hs_closurePoolTail = 0
    m.__hs_closurePoolCount = 0
    m.__hs_scopePool = []
    m.__hs_scopePoolHead = 0
    m.__hs_scopePoolTail = 0
    m.__hs_scopePoolCount = 0
    m.__hs_closurePoolHits = 0
    m.__hs_closurePoolMisses = 0
    m.__hs_scopePoolHits = 0
    m.__hs_scopePoolMisses = 0
    m.__hs_closurePoolRecycled = 0
    m.__hs_scopePoolRecycled = 0
    m.__hs_closurePoolDropped = 0
    m.__hs_scopePoolDropped = 0
end sub

sub hs_closure_pool_ensure()
    if m.__hs_closurePool = invalid
        hs_closure_pool_init()
    end if
end sub

sub hs_closure_pool_set_cap(closureCap as integer, scopeCap = -1 as integer)
    hs_closure_pool_ensure()
    if closureCap < 0 then closureCap = 0
    if scopeCap < 0 then scopeCap = closureCap
    if closureCap <> m.__hs_closurePoolCap
        m.__hs_closurePool.clear()
        m.__hs_closurePoolHead = 0
        m.__hs_closurePoolTail = 0
        m.__hs_closurePoolCount = 0
    end if
    if scopeCap <> m.__hs_scopePoolCap
        m.__hs_scopePool.clear()
        m.__hs_scopePoolHead = 0
        m.__hs_scopePoolTail = 0
        m.__hs_scopePoolCount = 0
    end if
    m.__hs_closurePoolCap = closureCap
    m.__hs_scopePoolCap = scopeCap
end sub

function hs_closure_pool_drain() as integer
    hs_closure_pool_ensure()
    drained = m.__hs_closurePoolCount + m.__hs_scopePoolCount
    m.__hs_closurePool.clear()
    m.__hs_closurePoolHead = 0
    m.__hs_closurePoolTail = 0
    m.__hs_closurePoolCount = 0
    m.__hs_scopePool.clear()
    m.__hs_scopePoolHead = 0
    m.__hs_scopePoolTail = 0
    m.__hs_scopePoolCount = 0
    return drained
end function

function hs_closure_pool_stats() as object
    hs_closure_pool_ensure()
    return {
        closureCount: m.__hs_closurePoolCount,
        scopeCount: m.__hs_scopePoolCount,
        closureCap: m.__hs_closurePoolCap,
        scopeCap: m.__hs_scopePoolCap,
        closureHits: m.__hs_closurePoolHits,
        closureMisses: m.__hs_closurePoolMisses,
        scopeHits: m.__hs_scopePoolHits,
        scopeMisses: m.__hs_scopePoolMisses,
        recycledClosures: m.__hs_closurePoolRecycled,
        recycledScopes: m.__hs_scopePoolRecycled,
        droppedClosures: m.__hs_closurePoolDropped,
        droppedScopes: m.__hs_scopePoolDropped
    }
end function

function hs_scope_pool_acquire(vars = invalid as dynamic, parentScope = invalid as dynamic) as dynamic
    if type(parentScope) = "<uninitialized>"
        parentScope = invalid
    end if
    hs_closure_pool_ensure()
    count = m.__hs_scopePoolCount
    if count > 0
        pool = m.__hs_scopePool
        head = m.__hs_scopePoolHead
        scope = pool[head]
        pool[head] = invalid
        head = head + 1
        if head >= m.__hs_scopePoolCap then head = 0
        count = count - 1
        m.__hs_scopePoolCount = count
        if count = 0
            m.__hs_scopePoolHead = 0
            m.__hs_scopePoolTail = 0
        else
            m.__hs_scopePoolHead = head
        end if
        m.__hs_scopePoolHits = m.__hs_scopePoolHits + 1
        scope.Delete("_hsScopeRecycled")
        if vars <> invalid
            scope.vars = vars
        else if scope.vars = invalid
            scope.vars = {}
        else if scope.vars.count() > 0
            scope.vars.clear()
        end if
        if parentScope <> invalid
            scope.parent = parentScope
        else if scope.doesExist("parent")
            scope.Delete("parent")
        end if
        return scope
    end if
    m.__hs_scopePoolMisses = m.__hs_scopePoolMisses + 1
    if vars = invalid
        vars = {}
    end if
    if parentScope <> invalid
        return {
            vars: vars,
            parent: parentScope
        }
    end if
    return {
        vars: vars
    }
end function

function hs_scope_recycle(scope as dynamic) as boolean
    if scope = invalid or type(scope) <> "roAssociativeArray" then return false
    if scope._hsScopeRecycled = true then return false
    vars = scope.vars
    if vars = invalid or type(vars) <> "roAssociativeArray" then return false
    if vars.count() > 0
        vars.clear()
    end if
    if scope.doesExist("parent")
        scope.Delete("parent")
    end if
    scope._hsScopeRecycled = true
    hs_closure_pool_ensure()
    cap = m.__hs_scopePoolCap
    if m.__hs_scopePoolCount < cap
        pool = m.__hs_scopePool
        tail = m.__hs_scopePoolTail
        if tail < pool.count()
            pool[tail] = scope
        else
            pool.push(scope)
        end if
        tail = tail + 1
        if tail >= cap then tail = 0
        m.__hs_scopePoolTail = tail
        m.__hs_scopePoolCount = m.__hs_scopePoolCount + 1
        m.__hs_scopePoolRecycled = m.__hs_scopePoolRecycled + 1
        return true
    end if
    m.__hs_scopePoolDropped = m.__hs_scopePoolDropped + 1
    return false
end function

function hs_closure_pool_acquire(func as dynamic, context as dynamic, initialArgs = invalid as dynamic, scope = invalid as dynamic, isArrowFunc = false as dynamic, paramMode = 3 as dynamic) as dynamic
    if paramMode = invalid then paramMode = 3
    hs_closure_pool_ensure()
    funcId = hs_getNextId()
    count = m.__hs_closurePoolCount
    if count > 0
        pool = m.__hs_closurePool
        head = m.__hs_closurePoolHead
        instance = pool[head]
        pool[head] = invalid
        head = head + 1
        if head >= m.__hs_closurePoolCap then head = 0
        count = count - 1
        m.__hs_closurePoolCount = count
        if count = 0
            m.__hs_closurePoolHead = 0
            m.__hs_closurePoolTail = 0
        else
            m.__hs_closurePoolHead = head
        end if
        m.__hs_closurePoolHits = m.__hs_closurePoolHits + 1
        instance.func = func
        instance.id = funcId
        instance._hid = funcId
        instance.context = context
        instance.isArrowFunc = isArrowFunc
        instance.scope = scope
        instance.paramMode = paramMode
        instance.Delete("_hsRecycled")
        if initialArgs <> invalid and initialArgs.count() > 0
            instance.initialArgs = initialArgs
        else if instance.doesExist("initialArgs")
            instance.Delete("initialArgs")
        end if
        return instance
    end if
    m.__hs_closurePoolMisses = m.__hs_closurePoolMisses + 1
    instance = {
        func: func,
        __hsClosure: true,
        id: funcId,
        _hid: funcId,
        context: context,
        isArrowFunc: isArrowFunc,
        scope: scope,
        paramMode: paramMode
    }
    if initialArgs <> invalid and initialArgs.count() > 0
        instance.initialArgs = initialArgs
    end if
    return instance
end function

function hs_closure_recycle(closure as dynamic) as boolean
    if closure = invalid or type(closure) <> "roAssociativeArray" then return false
    if closure.__hsClosure <> true then return false
    if closure._hsRecycled = true then return false
    scope = closure.scope
    sharedScope = (closure._hsSharedScope = true)
    arenaScope = closure._hsArenaScope
    closure.func = invalid
    closure.context = invalid
    closure.scope = invalid
    if closure.doesExist("initialArgs") then closure.Delete("initialArgs")
    if closure.doesExist("_hsArenaManaged") then closure.Delete("_hsArenaManaged")
    if closure.doesExist("_hsArenaScope") then closure.Delete("_hsArenaScope")
    if closure.doesExist("_hsSyncOwned") then closure.Delete("_hsSyncOwned")
    if closure.doesExist("_hsOneShotOwned") then closure.Delete("_hsOneShotOwned")
    if closure.doesExist("_hsPoolOwned") then closure.Delete("_hsPoolOwned")
    if closure.doesExist("_hsSharedScope") then closure.Delete("_hsSharedScope")
    closure._hsRecycled = true
    if not sharedScope and scope <> invalid and type(scope) = "roAssociativeArray" and scope.vars <> invalid
        hs_scope_recycle(scope)
    end if
    if arenaScope <> invalid
        hs_scope_recycle(arenaScope)
    end if
    hs_closure_pool_ensure()
    cap = m.__hs_closurePoolCap
    if m.__hs_closurePoolCount < cap
        pool = m.__hs_closurePool
        tail = m.__hs_closurePoolTail
        if tail < pool.count()
            pool[tail] = closure
        else
            pool.push(closure)
        end if
        tail = tail + 1
        if tail >= cap then tail = 0
        m.__hs_closurePoolTail = tail
        m.__hs_closurePoolCount = m.__hs_closurePoolCount + 1
        m.__hs_closurePoolRecycled = m.__hs_closurePoolRecycled + 1
        return true
    end if
    m.__hs_closurePoolDropped = m.__hs_closurePoolDropped + 1
    return false
end function

sub hs_closure_recycle_if_owned(closure as dynamic)
    if closure = invalid or type(closure) <> "roAssociativeArray" then return
    if closure.__hsClosure <> true then return
    if closure._hsSyncOwned = true or closure._hsOneShotOwned = true or closure._hsPoolOwned = true
        hs_closure_recycle(closure)
    end if
end sub

function hs_closure_mark_owned(closure as dynamic) as dynamic
    if closure <> invalid and type(closure) = "roAssociativeArray" and closure.__hsClosure = true
        closure._hsPoolOwned = true
    end if
    return closure
end function

function hs_closure_call_native(fn as dynamic, args as dynamic) as dynamic
    if args = invalid then return fn()
    if type(args) <> "roArray" then return fn(args)
    count = args.count()
    if count = 0 then return fn()
    if count = 1 then return fn(args[0])
    if count = 2 then return fn(args[0], args[1])
    if count = 3 then return fn(args[0], args[1], args[2])
    if count = 4 then return fn(args[0], args[1], args[2], args[3])
    if count = 5 then return fn(args[0], args[1], args[2], args[3], args[4])
    if count = 6 then return fn(args[0], args[1], args[2], args[3], args[4], args[5])
    if count = 7 then return fn(args[0], args[1], args[2], args[3], args[4], args[5], args[6])
    if count = 8 then return fn(args[0], args[1], args[2], args[3], args[4], args[5], args[6], args[7])
    return fn(args)
end function

function hs_closure_call(closure as dynamic, thisArg = invalid as dynamic, args = invalid as dynamic) as dynamic
    t = type(closure)
    if t <> "roAssociativeArray"
        if t = "Function" or t = "roFunction" then return hs_closure_call_native(closure, args)
        return invalid
    end if
    if closure.__hsClosure <> true
        if closure.call <> invalid
            if args = invalid then return closure.call(thisArg)
            return closure.call(thisArg, args)
        end if
        return invalid
    end if
    fn = closure.func
    if fn = invalid or closure._hsRecycled = true
        if m.__hs_is_dev = true
            if closure._hsRecycled = true then throw hs_error("TypeError: Invoked recycled closure after recycling")
            throw hs_error("TypeError: Invoked released closure")
        end if
        return invalid
    end if
    paramMode = closure.paramMode
    if thisArg = invalid or closure.isArrowFunc = true then thisArg = closure.context
    if paramMode = 19 and closure.scope <> invalid and thisArg <> invalid and type(args) = "roArray"
        if type(fn) = "roAssociativeArray" then return hs_closure_call(fn, thisArg, args)
        name = closure.scope
        candidate = thisArg[name]
        kind = type(candidate)
        if (kind = "Function" or kind = "roFunction") and candidate = fn then return thisArg[name](args[0])
    end if
    if paramMode = 9
        if type(fn) = "roAssociativeArray" then return hs_closure_call(fn, thisArg, args)
        name = closure.scope
        if thisArg = invalid then return fn()
        member = thisArg[name]
        kind = type(member)
        if (kind = "Function" or kind = "roFunction") and member = fn then return thisArg[name]()
        return hs_receiver_invoke(fn, thisArg, [])
    end if
    if paramMode = 0
        if type(fn) = "roAssociativeArray" then return hs_closure_call(fn, thisArg, args)
        if thisArg = invalid then return fn()
        return hs_receiver_invoke(fn, thisArg, [])
    end if
    if paramMode = 1
        if thisArg = invalid then return fn(closure.scope)
    else if paramMode = 4
        if thisArg = invalid then thisArg = m
        return fn(thisArg)
    else if paramMode = 5
        if thisArg = invalid then thisArg = m
        return fn(thisArg, closure.scope)
    else
        if args = invalid
            args = []
        else if type(args) <> "roArray"
            args = [args]
        end if
        initialArgs = closure.initialArgs
        if initialArgs <> invalid and initialArgs.count() > 0
            invokedArgs = []
            invokedArgs.append(initialArgs)
            for i = 0 to args.count() - 1
                invokedArgs.push(args[i])
            end for
            args = invokedArgs
        end if
        if thisArg = invalid
            if paramMode = 2 then return fn(args)
            if paramMode = 3 or paramMode = invalid then return fn(closure.scope, args)
            thisArg = m
        end if
        if paramMode = 6 then return fn(thisArg, args)
        if paramMode = 7 then return fn(thisArg, closure.scope, args)
        if paramMode <> invalid and paramMode >= 8
            if type(fn) = "roAssociativeArray" then return hs_closure_call(fn, thisArg, args)
            if paramMode > 9
                maximum = paramMode mod 9
                minimum = (paramMode \ 9) - 1
                if args.count() > maximum
                    args = hs_array_slice(args, 0, maximum)
                else if args.count() < minimum
                    padded = []
                    padded.append(args)
                    while padded.count() < minimum
                        padded.push(invalid)
                    end while
                    args = padded
                end if
                if closure.scope <> invalid
                    name = closure.scope
                    member = thisArg[name]
                    kind = type(member)
                    if (kind = "Function" or kind = "roFunction") and member = fn
                        if args.count() = 0 then return thisArg[name]()
                        if args.count() = 1 then return thisArg[name](args[0])
                    end if
                end if
            end if
            return hs_receiver_invoke(fn, thisArg, args)
        end if
    end if
    for each key in thisArg
        previous = thisArg[key]
        thisArg[key] = fn
        if paramMode = 2 then return thisArg[key](hs_receiver_replace(thisArg, key, previous, args))
        if paramMode = 1 then return thisArg[key](hs_receiver_replace(thisArg, key, previous, closure.scope))
        return thisArg[key](hs_receiver_replace(thisArg, key, previous, closure.scope), args)
    end for
    thisArg.__hsFunc = fn
    if paramMode = 2 then return thisArg.__hsFunc(hs_receiver_remove(thisArg, args))
    if paramMode = 1 then return thisArg.__hsFunc(hs_receiver_remove(thisArg, closure.scope))
    return thisArg.__hsFunc(hs_receiver_remove(thisArg, closure.scope), args)
end function

function hs_receiver_replace(target, key, previous, arg)
    target[key] = previous
    return arg
end function

function hs_receiver_remove(target, arg)
    target.Delete("__hsFunc")
    return arg
end function

function hs_closure_call_any(target as dynamic, rawArgs as dynamic) as dynamic
    if target = invalid then return invalid
    t = type(target)
    if t = "roAssociativeArray" and target.__hsClosure <> true
        return hs_callable_invoke(target, "call", rawArgs)
    end if
    if rawArgs = invalid or rawArgs.count() = 0
        return hs_closure_call(target, invalid, invalid)
    end if
    thisArg = rawArgs[0]
    if rawArgs.count() = 1
        return hs_closure_call(target, thisArg, invalid)
    end if
    return hs_closure_call(target, thisArg, hs_array_slice(rawArgs, 1))
end function

function hs_closure_apply_any(target as dynamic, rawArgs as dynamic) as dynamic
    if target = invalid then return invalid
    t = type(target)
    if t = "roAssociativeArray" and target.__hsClosure <> true
        return hs_callable_invoke(target, "apply", rawArgs)
    end if
    if rawArgs = invalid or rawArgs.count() = 0
        return hs_closure_apply(target, invalid, invalid)
    end if
    if rawArgs.count() = 1
        return hs_closure_apply(target, rawArgs[0], invalid)
    end if
    return hs_closure_apply(target, rawArgs[0], rawArgs[1])
end function

function hs_closure_bind_any(target as dynamic, rawArgs as dynamic) as dynamic
    if target = invalid then return invalid
    t = type(target)
    if t = "roAssociativeArray" and target.__hsClosure <> true
        return hs_callable_invoke(target, "bind", rawArgs)
    end if
    thisArg = invalid
    if rawArgs <> invalid and rawArgs.count() > 0 then thisArg = rawArgs[0]
    return hs_closure_bind(target, thisArg)
end function

function hs_closure_call_optional(closure as dynamic, thisArg = invalid as dynamic, args = invalid as dynamic) as dynamic
    if closure = invalid then return invalid
    return hs_closure_call(closure, thisArg, args)
end function

function hs_closure_apply(closure as dynamic, thisArg = invalid as dynamic, args = invalid as dynamic) as dynamic
    if closure = invalid then return invalid
    t = type(closure)
    if t = "roAssociativeArray" and closure.__hsClosure <> true
        if closure.apply <> invalid
            return closure.apply(thisArg, args)
        end if
        return invalid
    end if
    return hs_closure_call(closure, thisArg, args)
end function

function hs_closure_bind(closure as dynamic, thisArg = invalid as dynamic) as dynamic
    if closure = invalid then return invalid
    t = type(closure)
    if t = "Function" or t = "roFunction"
        if type(thisArg) = "roAssociativeArray" then return hs_function_create(closure, thisArg, invalid, false, invalid, true, 8)
        return closure
    end if
    if t <> "roAssociativeArray" then return invalid
    if closure.__hsClosure <> true
        if closure.bind <> invalid
            return closure.bind(thisArg)
        end if
        return invalid
    end if
    if closure._hsRecycled = true
        if m.__hs_is_dev = true
            throw hs_error("TypeError: Bound recycled closure after recycling")
        end if
        return invalid
    end if
    if closure.isArrowFunc = true
        thisArg = closure.context
    end if
    bound = hs_function_create(closure.func, thisArg, closure.initialArgs, false, closure.scope, true, closure.paramMode)
    if closure.scope <> invalid then bound._hsSharedScope = true
    return bound
end function

function hs_closure_rebind(closure as dynamic, thisArg = invalid as dynamic) as dynamic
    if closure = invalid then return invalid
    t = type(closure)
    if t = "Function" or t = "roFunction" then return closure
    if t <> "roAssociativeArray" then return invalid
    if closure.__hsClosure <> true
        if closure.bind <> invalid
            return closure.bind(thisArg)
        end if
        return invalid
    end if
    if closure._hsRecycled = true
        if m.__hs_is_dev = true
            throw hs_error("TypeError: Rebound recycled closure after recycling")
        end if
        return invalid
    end if
    if closure.isArrowFunc <> true
        closure.context = thisArg
        closure.isArrowFunc = true
    end if
    return closure
end function

function hs_scope_get(scope as dynamic, name as string) as dynamic
    while scope <> invalid
        vars = scope.vars
        if vars <> invalid and vars.doesExist(name)
            return vars[name]
        end if
        scope = scope.parent
    end while
    return invalid
end function

sub hs_scope_set(scope as dynamic, name as string, value as dynamic, operation = invalid as dynamic)
    if scope = invalid then return
    if operation <> invalid
        currentValue = hs_scope_get(scope, name)
        if operation = "++"
            value = currentValue + 1
        else if operation = "--"
            value = currentValue - 1
        else if operation = "+="
            value = currentValue + value
        else if operation = "-="
            value = currentValue - value
        else if operation = "*="
            value = currentValue * value
        else if operation = "/="
            value = currentValue / value
        else if operation = "%="
            value = hs_remainder(currentValue, value)
        end if
    end if
    if scope.vars <> invalid
        scope.vars.addReplace(name, value)
    end if
end sub

function hs_function_create(func as dynamic, context as dynamic, initialArgs = invalid as dynamic, isTemporary = true as dynamic, scope = invalid as dynamic, isArrowFunc = false as dynamic, paramMode = 3 as dynamic) as dynamic
    return hs_closure_pool_acquire(func, context, initialArgs, scope, isArrowFunc, paramMode)
end function

function hs_function_scope_create(vars = invalid as dynamic, parentScope = invalid as dynamic)
    return hs_scope_pool_acquire(vars, parentScope)
end function

'+++++++++++++++++++++++++++++++++++++++++++++++++++++++++++++
'++ Bounded-lifetime pooled closure allocators (sync & one-shot)
'+++++++++++++++++++++++++++++++++++++++++++++++++++++++++++++

function hs_closure_sync_alloc0(func as dynamic, context as dynamic, isArrowFunc = true as boolean, paramMode = 3 as dynamic) as dynamic
    entry = hs_closure_pool_acquire(func, context, invalid, invalid, isArrowFunc, paramMode)
    entry._hsSyncOwned = true
    return entry
end function

function hs_closure_sync_alloc1(func as dynamic, context as dynamic, isArrowFunc as boolean, k1 as string, v1 as dynamic, paramMode = 3 as dynamic) as dynamic
    scope = hs_scope_pool_acquire(invalid, invalid)
    scope.vars.addReplace(k1, v1)
    entry = hs_closure_pool_acquire(func, context, invalid, scope, isArrowFunc, paramMode)
    entry._hsSyncOwned = true
    return entry
end function

function hs_closure_sync_alloc2(func as dynamic, context as dynamic, isArrowFunc as boolean, k1 as string, v1 as dynamic, k2 as string, v2 as dynamic, paramMode = 3 as dynamic) as dynamic
    scope = hs_scope_pool_acquire(invalid, invalid)
    vars = scope.vars
    vars.addReplace(k1, v1)
    vars.addReplace(k2, v2)
    entry = hs_closure_pool_acquire(func, context, invalid, scope, isArrowFunc, paramMode)
    entry._hsSyncOwned = true
    return entry
end function

function hs_closure_sync_alloc3(func as dynamic, context as dynamic, isArrowFunc as boolean, k1 as string, v1 as dynamic, k2 as string, v2 as dynamic, k3 as string, v3 as dynamic, paramMode = 3 as dynamic) as dynamic
    scope = hs_scope_pool_acquire(invalid, invalid)
    vars = scope.vars
    vars.addReplace(k1, v1)
    vars.addReplace(k2, v2)
    vars.addReplace(k3, v3)
    entry = hs_closure_pool_acquire(func, context, invalid, scope, isArrowFunc, paramMode)
    entry._hsSyncOwned = true
    return entry
end function

function hs_closure_sync_alloc4(func as dynamic, context as dynamic, isArrowFunc as boolean, k1 as string, v1 as dynamic, k2 as string, v2 as dynamic, k3 as string, v3 as dynamic, k4 as string, v4 as dynamic, paramMode = 3 as dynamic) as dynamic
    scope = hs_scope_pool_acquire(invalid, invalid)
    vars = scope.vars
    vars.addReplace(k1, v1)
    vars.addReplace(k2, v2)
    vars.addReplace(k3, v3)
    vars.addReplace(k4, v4)
    entry = hs_closure_pool_acquire(func, context, invalid, scope, isArrowFunc, paramMode)
    entry._hsSyncOwned = true
    return entry
end function

function hs_closure_sync_allocN(func as dynamic, context as dynamic, isArrowFunc as boolean, pairs as dynamic, paramMode = 3 as dynamic) as dynamic
    scope = hs_scope_pool_acquire(invalid, invalid)
    if pairs <> invalid
        vars = scope.vars
        i = 0
        n = pairs.count()
        while i < n - 1
            vars.addReplace(pairs[i], pairs[i + 1])
            i = i + 2
        end while
    end if
    entry = hs_closure_pool_acquire(func, context, invalid, scope, isArrowFunc, paramMode)
    entry._hsSyncOwned = true
    return entry
end function

function hs_closure_oneshot_alloc0(func as dynamic, context as dynamic, isArrowFunc = true as boolean, paramMode = 3 as dynamic) as dynamic
    entry = hs_closure_pool_acquire(func, context, invalid, invalid, isArrowFunc, paramMode)
    entry._hsOneShotOwned = true
    return entry
end function

function hs_closure_oneshot_alloc1(func as dynamic, context as dynamic, isArrowFunc as boolean, k1 as string, v1 as dynamic, paramMode = 3 as dynamic) as dynamic
    scope = hs_scope_pool_acquire(invalid, invalid)
    scope.vars.addReplace(k1, v1)
    entry = hs_closure_pool_acquire(func, context, invalid, scope, isArrowFunc, paramMode)
    entry._hsOneShotOwned = true
    return entry
end function

function hs_closure_oneshot_alloc2(func as dynamic, context as dynamic, isArrowFunc as boolean, k1 as string, v1 as dynamic, k2 as string, v2 as dynamic, paramMode = 3 as dynamic) as dynamic
    scope = hs_scope_pool_acquire(invalid, invalid)
    vars = scope.vars
    vars.addReplace(k1, v1)
    vars.addReplace(k2, v2)
    entry = hs_closure_pool_acquire(func, context, invalid, scope, isArrowFunc, paramMode)
    entry._hsOneShotOwned = true
    return entry
end function

function hs_closure_oneshot_alloc3(func as dynamic, context as dynamic, isArrowFunc as boolean, k1 as string, v1 as dynamic, k2 as string, v2 as dynamic, k3 as string, v3 as dynamic, paramMode = 3 as dynamic) as dynamic
    scope = hs_scope_pool_acquire(invalid, invalid)
    vars = scope.vars
    vars.addReplace(k1, v1)
    vars.addReplace(k2, v2)
    vars.addReplace(k3, v3)
    entry = hs_closure_pool_acquire(func, context, invalid, scope, isArrowFunc, paramMode)
    entry._hsOneShotOwned = true
    return entry
end function

function hs_closure_oneshot_alloc4(func as dynamic, context as dynamic, isArrowFunc as boolean, k1 as string, v1 as dynamic, k2 as string, v2 as dynamic, k3 as string, v3 as dynamic, k4 as string, v4 as dynamic, paramMode = 3 as dynamic) as dynamic
    scope = hs_scope_pool_acquire(invalid, invalid)
    vars = scope.vars
    vars.addReplace(k1, v1)
    vars.addReplace(k2, v2)
    vars.addReplace(k3, v3)
    vars.addReplace(k4, v4)
    entry = hs_closure_pool_acquire(func, context, invalid, scope, isArrowFunc, paramMode)
    entry._hsOneShotOwned = true
    return entry
end function

function hs_closure_oneshot_allocN(func as dynamic, context as dynamic, isArrowFunc as boolean, pairs as dynamic, paramMode = 3 as dynamic) as dynamic
    scope = hs_scope_pool_acquire(invalid, invalid)
    if pairs <> invalid
        vars = scope.vars
        i = 0
        n = pairs.count()
        while i < n - 1
            vars.addReplace(pairs[i], pairs[i + 1])
            i = i + 2
        end while
    end if
    entry = hs_closure_pool_acquire(func, context, invalid, scope, isArrowFunc, paramMode)
    entry._hsOneShotOwned = true
    return entry
end function

'+++++++++++++++++++++++++++++++++++++++++++++++++++++++++++++
'++ Closure slots and double-buffered render arena
'+++++++++++++++++++++++++++++++++++++++++++++++++++++++++++++

function hs_closure_slot_get(owner as dynamic, slotKey as string, func as dynamic, context as dynamic, isArrowFunc = true as boolean, paramMode = 3 as dynamic, memberName = invalid) as dynamic
    if paramMode = invalid then paramMode = 3
    if owner = invalid
        return hs_function_create(func, context, invalid, false, memberName, isArrowFunc, paramMode)
    end if
    slots = owner.__hsClosureSlots
    if slots = invalid
        slots = {}
        owner.__hsClosureSlots = slots
    end if
    existing = slots[slotKey]
    if existing <> invalid
        existing.func = func
        existing.context = context
        existing.isArrowFunc = isArrowFunc
        existing.paramMode = paramMode
        if existing.doesExist("_hsRecycled")
            existing.scope = memberName
            existing.Delete("_hsRecycled")
        end if
        return existing
    end if
    closure = hs_function_create(func, context, invalid, false, memberName, isArrowFunc, paramMode)
    slots[slotKey] = closure
    return closure
end function

sub hs_closure_arena_begin(owner as dynamic)
    if owner = invalid then return
    depth = owner.__hsRenderArenaDepth
    if depth = invalid
        depth = 0
    end if
    owner.__hsRenderArenaDepth = depth + 1
    if depth = 0
        arena = owner.__hsRenderArena
        if arena <> invalid
            arena.stagingCursor = 0
        end if
    end if
end sub

sub hs_closure_arena_wipe_buffer(buf as dynamic, count as integer, clearShellScope = false as boolean)
    if buf = invalid then return
    limit = buf.count()
    if count >= 0 and count < limit
        limit = count
    end if
    for i = 0 to limit - 1
        entry = buf[i]
        if entry <> invalid
            if clearShellScope
                ' Inactive arena buffers were wiped with _hsRecycled = true on commit/abort
                ' so dev builds throw on stale invocation, while staying in arena.buffers.
                ' Clear that marker here so hs_closure_recycle returns both entry and
                ' entry._hsArenaScope to the global pools on release().
                if entry.doesExist("_hsRecycled") then entry.Delete("_hsRecycled")
                hs_closure_recycle(entry)
            else
                entry.context = invalid
                entry.func = invalid
                entry._hsRecycled = true
                scope = entry.scope
                if scope <> invalid
                    if scope.vars <> invalid
                        scope.vars.clear()
                    end if
                    if scope.doesExist("parent")
                        scope.Delete("parent")
                    end if
                    entry.scope = invalid
                end if
                arenaScope = entry._hsArenaScope
                if arenaScope <> invalid
                    if arenaScope.vars <> invalid
                        arenaScope.vars.clear()
                    end if
                    if arenaScope.doesExist("parent")
                        arenaScope.Delete("parent")
                    end if
                end if
            end if
        end if
    end for
end sub

sub hs_closure_arena_commit(owner as dynamic)
    if owner = invalid then return
    depth = owner.__hsRenderArenaDepth
    if depth = invalid or depth <= 0 then return
    depth = depth - 1
    owner.__hsRenderArenaDepth = depth
    if depth > 0 then return
    arena = owner.__hsRenderArena
    if arena = invalid then return
    stagingIdx = arena.stagingIdx
    prevActive = arena.activeIdx
    arena.usedCounts[stagingIdx] = arena.stagingCursor
    arena.activeIdx = stagingIdx
    arena.stagingIdx = prevActive
    hs_closure_arena_wipe_buffer(arena.buffers[prevActive], arena.usedCounts[prevActive], false)
    arena.usedCounts[prevActive] = 0
    arena.stagingCursor = 0
end sub

sub hs_closure_arena_abort(owner as dynamic)
    if owner = invalid then return
    depth = owner.__hsRenderArenaDepth
    if depth = invalid or depth <= 0 then return
    depth = depth - 1
    owner.__hsRenderArenaDepth = depth
    if depth > 0 then return
    arena = owner.__hsRenderArena
    if arena = invalid then return
    stagingIdx = arena.stagingIdx
    hs_closure_arena_wipe_buffer(arena.buffers[stagingIdx], arena.stagingCursor, false)
    arena.usedCounts[stagingIdx] = 0
    arena.stagingCursor = 0
end sub

function hs_closure_arena_next(owner as dynamic, func as dynamic, context as dynamic, isArrowFunc as boolean, needsScope as boolean, paramMode = 3 as dynamic) as dynamic
    if paramMode = invalid then paramMode = 3
    if owner = invalid
        scope = invalid
        if needsScope then scope = hs_scope_pool_acquire(invalid, invalid)
        return hs_function_create(func, context, invalid, false, scope, isArrowFunc, paramMode)
    end if
    depth = owner.__hsRenderArenaDepth
    if depth = invalid or depth <= 0
        scope = invalid
        if needsScope then scope = hs_scope_pool_acquire(invalid, invalid)
        return hs_function_create(func, context, invalid, false, scope, isArrowFunc, paramMode)
    end if
    arena = owner.__hsRenderArena
    if arena = invalid
        arena = {
            buffers: [[], []],
            activeIdx: 0,
            stagingIdx: 1,
            stagingCursor: 0,
            usedCounts: [0, 0]
        }
        owner.__hsRenderArena = arena
    end if
    buf = arena.buffers[arena.stagingIdx]
    cursor = arena.stagingCursor
    arena.stagingCursor = cursor + 1
    if cursor < buf.count()
        entry = buf[cursor]
        entry.func = func
        entry.context = context
        entry.isArrowFunc = isArrowFunc
        entry.paramMode = paramMode
        if entry.doesExist("_hsRecycled") then entry.Delete("_hsRecycled")
        if needsScope
            scope = entry._hsArenaScope
            if scope = invalid
                scope = hs_scope_pool_acquire(invalid, invalid)
                entry._hsArenaScope = scope
            else
                if scope.doesExist("parent") then scope.Delete("parent")
                if scope.vars.count() > 0
                    scope.vars.clear()
                end if
            end if
            entry.scope = scope
        else
            entry.scope = invalid
        end if
        return entry
    end if
    scope = invalid
    if needsScope
        scope = hs_scope_pool_acquire(invalid, invalid)
    end if
    entry = hs_function_create(func, context, invalid, false, scope, isArrowFunc, paramMode)
    entry._hsArenaManaged = true
    if scope <> invalid
        entry._hsArenaScope = scope
    end if
    buf.push(entry)
    return entry
end function

function hs_closure_arena_alloc0(owner as dynamic, func as dynamic, context as dynamic, isArrowFunc = true as boolean, paramMode = 3 as dynamic) as dynamic
    return hs_closure_arena_next(owner, func, context, isArrowFunc, false, paramMode)
end function

function hs_closure_arena_alloc1(owner as dynamic, func as dynamic, context as dynamic, isArrowFunc as boolean, k1 as string, v1 as dynamic, paramMode = 3 as dynamic) as dynamic
    entry = hs_closure_arena_next(owner, func, context, isArrowFunc, true, paramMode)
    entry.scope.vars.addReplace(k1, v1)
    return entry
end function

function hs_closure_arena_alloc2(owner as dynamic, func as dynamic, context as dynamic, isArrowFunc as boolean, k1 as string, v1 as dynamic, k2 as string, v2 as dynamic, paramMode = 3 as dynamic) as dynamic
    entry = hs_closure_arena_next(owner, func, context, isArrowFunc, true, paramMode)
    vars = entry.scope.vars
    vars.addReplace(k1, v1)
    vars.addReplace(k2, v2)
    return entry
end function

function hs_closure_arena_alloc3(owner as dynamic, func as dynamic, context as dynamic, isArrowFunc as boolean, k1 as string, v1 as dynamic, k2 as string, v2 as dynamic, k3 as string, v3 as dynamic, paramMode = 3 as dynamic) as dynamic
    entry = hs_closure_arena_next(owner, func, context, isArrowFunc, true, paramMode)
    vars = entry.scope.vars
    vars.addReplace(k1, v1)
    vars.addReplace(k2, v2)
    vars.addReplace(k3, v3)
    return entry
end function

function hs_closure_arena_alloc4(owner as dynamic, func as dynamic, context as dynamic, isArrowFunc as boolean, k1 as string, v1 as dynamic, k2 as string, v2 as dynamic, k3 as string, v3 as dynamic, k4 as string, v4 as dynamic, paramMode = 3 as dynamic) as dynamic
    entry = hs_closure_arena_next(owner, func, context, isArrowFunc, true, paramMode)
    vars = entry.scope.vars
    vars.addReplace(k1, v1)
    vars.addReplace(k2, v2)
    vars.addReplace(k3, v3)
    vars.addReplace(k4, v4)
    return entry
end function

function hs_closure_arena_allocN(owner as dynamic, func as dynamic, context as dynamic, isArrowFunc as boolean, pairs as dynamic, paramMode = 3 as dynamic) as dynamic
    entry = hs_closure_arena_next(owner, func, context, isArrowFunc, true, paramMode)
    if pairs <> invalid
        vars = entry.scope.vars
        i = 0
        n = pairs.count()
        while i < n - 1
            vars.addReplace(pairs[i], pairs[i + 1])
            i = i + 2
        end while
    end if
    return entry
end function

sub hs_closure_release(owner as dynamic)
    if owner = invalid then return
    slots = owner.__hsClosureSlots
    if slots <> invalid
        for each key in slots
            c = slots[key]
            if c <> invalid
                hs_closure_recycle(c)
            end if
        end for
        slots.clear()
        owner.Delete("__hsClosureSlots")
    end if
    arena = owner.__hsRenderArena
    if arena <> invalid
        buffers = arena.buffers
        if buffers <> invalid
            for bi = 0 to buffers.count() - 1
                buf = buffers[bi]
                hs_closure_arena_wipe_buffer(buf, -1, true)
                if buf <> invalid
                    buf.clear()
                end if
            end for
            buffers.clear()
        end if
        owner.Delete("__hsRenderArena")
    end if
    if owner.doesExist("__hsRenderArenaDepth")
        owner.Delete("__hsRenderArenaDepth")
    end if
end sub

'+++++++++++++++++++++++++++++++++++++++++++++++++++++++++++++
'++ Module support
'+++++++++++++++++++++++++++++++++++++++++++++++++++++++++++++

function hs_core_module_create(name as string)
    module = {
        __hs_moduleName: name
        hs_staticMembers: {}
        __hs_getStaticMember: function(className, name, isGetter = false)
            memberValue = m.hs_staticMembers[className + "." + name]
            if isGetter = true and hs_isFunction(memberValue)
                return memberValue()
            end if
            return memberValue
        end function
        __hs_setStaticMember: function(className, name, value, modifier = invalid, isSetter = false)
            memberKey = className + "." + name
            memberValue = m.hs_staticMembers[memberKey]
            if isSetter = true and hs_isFunction(memberValue)
                memberValue(value)
                return value
            end if
            if modifier <> invalid
                value = hs_value_operation(memberValue, modifier)
            end if
            m.hs_staticMembers[memberKey] = value
            return value
        end function
        __hs_getFunctionPointer: function(funcName as string)
            return m.__hs_moduleName + "." + funcName
        end function
    }

    return module
end function

function hs_resolveAsyncFunctionPointer(s as string) as dynamic
    if not hs_isString(s)
        throw hs_error("TypeError: Pointer should be a string or [string].")
    end if

    parts = s.split(".")
    if parts.count() < 2
        throw hs_error("ReferenceError: Invalid pointer format '" + s + "'")
    end if

    moduleName = parts[0]
    functionName = parts[1]

    module = hs_getModuleByName(moduleName)
    if module = invalid
        throw hs_error("ReferenceError: Module '" + moduleName + "' not found")
    end if
    fn = module[functionName]

    if fn = invalid
        throw hs_error("ReferenceError: Function '" + functionName + "' of module '" + moduleName + "' not resolved")
    end if
    ' Wrap in a closure that adapts (scope,args) to positional args
    wrapped = function(scope as dynamic, args as dynamic) as dynamic
        actualFn = invalid
        if scope <> invalid then actualFn = scope.__asyncFn
        if actualFn = invalid then
            throw hs_error("AsyncFunctionPointer: internal error, missing __asyncFn")
        end if
        if args = invalid then
            return actualFn()
        end if
        c = args.count()
        if c = 0 then
            return actualFn()
        else if c = 1 then
            return actualFn(args[0])
        else if c = 2 then
            return actualFn(args[0], args[1])
        else if c = 3 then
            return actualFn(args[0], args[1], args[2])
        else if c = 4 then
            return actualFn(args[0], args[1], args[2], args[3])
        else if c = 5 then
            return actualFn(args[0], args[1], args[2], args[3], args[4])
        else
            throw hs_error("AsyncFunctionPointer supports up to 5 args; got " + c.toStr().trim())
        end if
    end function

    return hs_function_create(wrapped, invalid, invalid, true, { __asyncFn: fn }, false)
end function

' __HS_ASYNC_RUNTIME_START__
'+++++++++++++++++++++++++++++++++++++++++++++++++++++++++++++
'++ Async/await state-machine runtime (hs_async_*)
'++
'++ A transpiled `async function` becomes a WRAPPER (original name/signature;
'++ allocates one state AA, drives it, returns an HsPromise) and a STEP
'++ function (a while/dispatch state machine over __hsStep block ids). The
'++ trampoline below runs blocks until the function completes (step returns 0)
'++ or reaches an await (step returns 1 with the awaited value in __hsAwaited).
'++ Every await suspends and queues its continuation on the current
'++ interpreter's scheduler, including plain values and settled promises.
'++
'++ Error semantics: BrightScript try/catch cannot span a suspension, so
'++ lowered try/catch uses a STATIC region table (__hsRegions: block id ->
'++ protecting catch-block id, -1 when unprotected). Synchronous throws are
'++ caught around the step invocation; rejected awaits arrive via the
'++ rejection callback; both dispatch to the region's catch block with the
'++ error in __hsError, or reject the result promise when unprotected.
'+++++++++++++++++++++++++++++++++++++++++++++++++++++++++++++

' One FIFO scheduler is stored on each BrightScript interpreter's global AA.
' Registration uses TimerService's guarded timer loop rather than its unguarded
' tickable snapshot. Tests and unusual hosts can still call hs_async_drain
' directly, and later enqueues retry once TimerService exists.
function hs_async_getScheduler() as dynamic
    gaa = GetGlobalAA()
    scheduler = gaa.__hsAsyncScheduler
    if scheduler = invalid
        scheduler = {
            queue: []
            head: 0
            draining: false
            registered: false
            timerId: invalid
            timerCallback: invalid
            timerService: invalid
        }
        gaa.__hsAsyncScheduler = scheduler
    end if
    return scheduler
end function

function hs_async_schedulerUsesTimerService(scheduler as dynamic, timerService as dynamic) as boolean
    previous = scheduler.timerService
    if previous = invalid or timerService = invalid then return false

    ' Hosanna class instances have stable _hid values. Lightweight host/test
    ' TimerService AAs may not, in which case retaining the same stored object is
    ' the best identity signal available to BrightScript.
    previousId = previous._hid
    currentId = timerService._hid
    if previousId <> invalid or currentId <> invalid
        return previousId <> invalid and currentId <> invalid and previousId = currentId
    end if
    return true
end function

function hs_async_schedulerTimerIsActive(timerService as dynamic, timerId as dynamic) as boolean
    if timerService = invalid or timerId = invalid then return false

    ' Prefer an explicit host contract when available.
    isActiveFn = timerService.Lookup("isTimerActive")
    isActiveType = type(isActiveFn)
    if isActiveType = "roFunction" or isActiveType = "Function"
        try
            return timerService.isTimerActive(timerId)
        catch e
            return false
        end try
    end if

    ' Hosanna TimerService keeps its active timers in this AA. clearTimers()
    ' replaces it, so checking the retained id lets the next async enqueue
    ' restore the pump instead of leaving the scheduler permanently wedged.
    timers = timerService.Lookup("timers")
    if type(timers) = "roAssociativeArray"
        return timers.DoesExist(timerId.toStr().trim())
    end if

    ' Unknown TimerService implementations cannot be inspected safely. Preserve
    ' the original one-registration behavior rather than installing duplicates.
    return true
end function

function hs_async_tryRegisterScheduler(scheduler as dynamic, gaa as dynamic) as void
    if gaa = invalid then return
    container = gaa.__hs_container
    if container = invalid then return
    timerService = container.timerService
    if timerService = invalid then return

    if scheduler.registered
        if hs_async_schedulerUsesTimerService(scheduler, timerService) and hs_async_schedulerTimerIsActive(timerService, scheduler.timerId)
            return
        end if
        scheduler.registered = false
        scheduler.timerId = invalid
    end if

    setTimerFn = timerService.Lookup("setTimer")
    setTimerType = type(setTimerFn)
    if setTimerType <> "roFunction" and setTimerType <> "Function" then return

    try
        if scheduler.timerCallback = invalid
            scheduler.timerCallback = hs_function_create(hs_async_timerDrainRaw, invalid, invalid, true, invalid, true, 0)
        end if
        scheduler.timerId = timerService.setTimer(scheduler.timerCallback, 0, false)
        scheduler.timerService = timerService
        scheduler.registered = true
    catch e
        scheduler.registered = false
    end try
end function

function hs_async_timerDrainRaw() as dynamic
    scheduler = hs_async_getScheduler()
    scheduler.registered = false
    scheduler.timerId = invalid
    hs_async_drain()
    return invalid
end function

function hs_async_enqueue(job as dynamic) as void
    scheduler = hs_async_getScheduler()
    scheduler.queue.push(job)
    if not scheduler.draining then hs_async_tryRegisterScheduler(scheduler, GetGlobalAA())
end function

function hs_async_logSchedulerError(label as string, err as dynamic) as void
    logError = invalid
    try
        if hs_async_isDebug()
            print "[hs_async] " ; label ; ": " ; err
        end if
    catch e
        logError = e
    end try
end function

' Last-resort settlement when scheduler error routing itself fails. Mark the
' state settled before calling user-observable Promise code so it cannot remain
' silently pending even if rejection callbacks are hostile.
function hs_async_forceRejectState(s as dynamic, err as dynamic) as void
    if type(s) <> "roAssociativeArray" then return
    if s.__hsSettled then return
    s.__hsDriving = false
    s.__hsSettled = true
    p = invalid
    if s.__hsIsGenerator = true
        s.__hsGenState = "completed"
        if s.__hsGenCurrent <> invalid
            p = s.__hsGenCurrent.promise
            s.__hsGenCurrent = invalid
        end if
        s.__hsGenQueue = []
    else
        p = s.__hsPromise
    end if
    cleanupError = invalid
    try
        hs_async_releaseState(s)
    catch e
        cleanupError = e
    end try
    if p <> invalid
        rejectError = invalid
        try
            p.reject(err)
        catch e
            rejectError = e
        end try
    end if
    if cleanupError <> invalid
        hs_async_logSchedulerError("state cleanup failed", cleanupError)
    end if
end function

function hs_async_recoverJobState(job as dynamic, jobError as dynamic) as void
    s = invalid
    lookupError = invalid
    try
        if job <> invalid then s = job.state
    catch e
        lookupError = e
    end try
    if lookupError <> invalid
        hs_async_logSchedulerError("job state lookup failed", lookupError)
        return
    end if
    if type(s) <> "roAssociativeArray" then return
    if s.__hsPromise = invalid then return
    if s.__hsSettled then return

    s.__hsDriving = false
    routeError = invalid
    shouldContinue = false
    try
        shouldContinue = hs_async_dispatchError(s, jobError)
    catch e
        routeError = e
    end try
    if routeError <> invalid
        hs_async_forceRejectState(s, routeError)
        hs_async_logSchedulerError("job error routing failed", routeError)
        return
    end if
    if shouldContinue
        enqueueError = invalid
        try
            hs_async_enqueue({ kind: "drive", state: s })
        catch e
            enqueueError = e
        end try
        if enqueueError <> invalid
            hs_async_forceRejectState(s, enqueueError)
            hs_async_logSchedulerError("job recovery enqueue failed", enqueueError)
        end if
    end if
end function

' Execute one job behind an error boundary so a hostile callback or malformed
' job cannot wedge the drain guard or suppress later FIFO work.
function hs_async_runJob(job as dynamic) as void
    jobError = invalid
    try
        if job <> invalid
            kind = job.kind
            if kind = "drive"
                hs_async_drive(job.state)
            else if kind = "reaction"
                hs_async_runReaction(job)
            else if kind = "awaiter"
                hs_async_runAwaiter(job)
            else if kind = "promise-adoption"
                hs_async_runPromiseAdoptionObserver(job)
            else if kind = "state-adoption"
                hs_async_runStateAdoptionObserver(job)
            else if kind = "legacy-callback"
                hs_async_runLegacyCallback(job)
            else if kind = "unhandled-check"
                hs_async_runUnhandledCheck(job)
            else if kind = "adopt-resolve"
                hs_async_runAdoptResolve(job)
            else if kind = "adopt-reject"
                hs_async_runAdoptReject(job)
            else if kind = "promise-assimilate"
                hs_async_runPromiseAssimilate(job)
            end if
        end if
    catch e
        jobError = e
    end try
    if jobError <> invalid
        recoveryError = invalid
        try
            hs_async_recoverJobState(job, jobError)
        catch e
            recoveryError = e
        end try
        hs_async_logSchedulerError("scheduler job failed", jobError)
        if recoveryError <> invalid
            fallbackError = invalid
            try
                if job <> invalid then hs_async_forceRejectState(job.state, recoveryError)
            catch e
                fallbackError = e
            end try
            hs_async_logSchedulerError("scheduler job recovery failed", recoveryError)
            if fallbackError <> invalid
                hs_async_logSchedulerError("scheduler fallback rejection failed", fallbackError)
            end if
        end if
    end if
end function

function hs_async_drain() as void
    scheduler = hs_async_getScheduler()
    if scheduler.draining then return
    scheduler.draining = true
    drainError = invalid
    try
        while scheduler.head < scheduler.queue.count()
            job = scheduler.queue[scheduler.head]
            scheduler.queue[scheduler.head] = invalid
            scheduler.head = scheduler.head + 1
            hs_async_runJob(job)
        end while
    catch e
        drainError = e
    end try
    ' Replacing the array releases processed jobs and keeps the next cycle
    ' independent from references retained by the completed drain.
    scheduler.queue = []
    scheduler.head = 0
    scheduler.draining = false
    if drainError <> invalid
        hs_async_logSchedulerError("scheduler drain failed", drainError)
    end if
end function

' Async-only pointer resolution. A bare function-value call does not inherit
' the target module's `m`, so lowered module wrappers must be invoked through
' their module AA. The compiler rewrites resolver references to this helper
' only when enableAsyncAwait is true.
function hs_async_resolveFunctionPointer(s as string) as dynamic
    if not hs_isString(s)
        throw hs_error("TypeError: Pointer should be a string or [string].")
    end if

    parts = s.split(".")
    if parts.count() < 2
        throw hs_error("ReferenceError: Invalid pointer format '" + s + "'")
    end if

    moduleName = parts[0]
    functionName = parts[1]
    module = hs_getModuleByName(moduleName)
    if module = invalid
        throw hs_error("ReferenceError: Module '" + moduleName + "' not found")
    end if
    fn = module[functionName]
    if fn = invalid
        throw hs_error("ReferenceError: Function '" + functionName + "' of module '" + moduleName + "' not resolved")
    end if

    wrapped = function(scope as dynamic, args as dynamic) as dynamic
        actualFn = invalid
        actualModule = invalid
        if scope <> invalid then
            actualFn = scope.__asyncFn
            actualModule = scope.__asyncModule
        end if
        if actualFn = invalid then
            throw hs_error("AsyncFunctionPointer: internal error, missing __asyncFn")
        end if
        if actualModule = invalid then
            throw hs_error("AsyncFunctionPointer: internal error, missing __asyncModule")
        end if

        c = 0
        if args <> invalid then c = args.count()
        if c > 5 then
            throw hs_error("AsyncFunctionPointer supports up to 5 args; got " + c.toStr().trim())
        end if
        actualModule.__hsAsyncPtrCallFn = actualFn
        result = invalid
        try
            if c = 0 then
                result = actualModule.__hsAsyncPtrCallFn()
            else if c = 1 then
                result = actualModule.__hsAsyncPtrCallFn(args[0])
            else if c = 2 then
                result = actualModule.__hsAsyncPtrCallFn(args[0], args[1])
            else if c = 3 then
                result = actualModule.__hsAsyncPtrCallFn(args[0], args[1], args[2])
            else if c = 4 then
                result = actualModule.__hsAsyncPtrCallFn(args[0], args[1], args[2], args[3])
            else if c = 5 then
                result = actualModule.__hsAsyncPtrCallFn(args[0], args[1], args[2], args[3], args[4])
            end if
        catch caught
            actualModule.Delete("__hsAsyncPtrCallFn")
            throw caught
        end try
        actualModule.Delete("__hsAsyncPtrCallFn")
        return result
    end function

    return hs_function_create(wrapped, invalid, invalid, true, { __asyncFn: fn, __asyncModule: module }, false)
end function

' True when v looks like an HsPromise-style thenable: an AA whose `then` member
' is an actual function. Plain data objects that happen to carry a "then" key
' (e.g. parsed JSON) must resolve as values, not crash the subscribe call.
function hs_async_isThenable(v as dynamic) as boolean
    if type(v) <> "roAssociativeArray" then return false
    if not v.DoesExist("then") then return false
    t = type(v.Lookup("then"))
    return t = "roFunction" or t = "Function"
end function

function hs_async_isDebug() as boolean
    gaa = GetGlobalAA()
    if gaa = invalid then return false
    return gaa.__hsAsyncDebug = true
end function

' Creates the per-invocation state AA for a lowered async function.
' thisContext: the m the step function must run with (class instance / module AA / caller m)
' stepFn: the raw step function value the wrapper homed for this class/module
function hs_async_createState(thisContext as dynamic, stepFn as dynamic) as dynamic
    s = {
        __hsStep: 0
        __hsStepFn: stepFn
        __hsThis: thisContext
        __hsRegions: invalid
        __hsAwaited: invalid
        __hsResumeValue: invalid
        __hsResumePending: false
        __hsResumeIsError: false
        __hsError: invalid
        __hsResult: invalid
        __hsDriving: false
        __hsSettled: false
        __hsOnResolved: invalid
        __hsOnRejected: invalid
        __hsWaiter: invalid
        __hsAwaitChain: invalid
    }
    s.__hsPromise = hs_async_newPromise()
    ' Legacy pending promises allocate bridge callbacks lazily. Plain values,
    ' settled promises, and internal async promises need no callback pair.
    return s
end function

' Scheduler-aware async results structurally clone HsPromise so existing type
' and field checks continue to work without changing application-created
' HsPromise behavior. The clone shares immutable class members, resets every
' mutable legacy/async field, and replaces settlement/reaction methods with
' raw runtime functions. Inherited catch/finally dynamically dispatch through
' m.then, so they automatically use the queued override.
function hs_async_newPromise() as dynamic
    template = m.__hsAsyncPromiseTemplate
    if template = invalid
        promiseClass = hs_getClassByName("HsPromise")
        if promiseClass = invalid
            throw hs_error("TypeError: async function requires the HsPromise runtime class, but it is not registered")
        end if
        template = promiseClass()
        m.__hsAsyncPromiseTemplate = template
    end if
    p = {}
    p.Append(template)
    p.state = "pending"
    p.value = invalid
    p.reason = invalid
    p.onFulfilledCallbacks = []
    p.onRejectedCallbacks = []
    p.__hsAsyncPromise = true
    p.__hsLocked = false
    p.__hsObserved = false
    p.__hsUnhandledCheckQueued = false
    p.__hsUnhandledReported = false
    p.__hsObservers = []
    ' Compatibility/tag field for earlier scheduler-aware builds. Observer
    ' ordering is owned exclusively by __hsObservers.
    p.__hsWaiters = []
    p._hid = hs_getNextId()
    p.resolve = hs_async_promiseResolve
    p.reject = hs_async_promiseReject
    p.then = hs_async_promiseThen
    return p
end function

function hs_async_initializePromise(p as dynamic) as void
    p.__hsAsyncPromise = true
    p.__hsLocked = false
    p.__hsObserved = false
    p.__hsUnhandledCheckQueued = false
    p.__hsUnhandledReported = false
    p.__hsObservers = []
    p.__hsWaiters = []
end function

function hs_async_isSamePromise(left as dynamic, right as dynamic) as boolean
    if type(left) <> "roAssociativeArray" then return false
    if type(right) <> "roAssociativeArray" then return false

    same = false
    try
        utils = m.__hs_roUtils
        if utils <> invalid then same = utils.IsSameObject(left, right)
    catch e
        same = false
    end try
    if same then return true

    ' brs-engine's roUtils polyfill cannot compare object identity. Hosanna
    ' objects carry a unique _hid, which is also useful on older Roku runtimes.
    leftId = left._hid
    rightId = right._hid
    return leftId <> invalid and rightId <> invalid and leftId = rightId
end function

function hs_async_trackThenable(owner as dynamic, value as dynamic) as boolean
    if owner.__hsAwaitChain = invalid then owner.__hsAwaitChain = []
    for each seenPromise in owner.__hsAwaitChain
        if hs_async_isSamePromise(seenPromise, value) then return false
    end for
    owner.__hsAwaitChain.push(value)
    return true
end function

function hs_async_isReactionHandler(callback as dynamic) as boolean
    if hs_isFunction(callback) then return true
    if type(callback) <> "roAssociativeArray" then return false
    return callback.__hsClosure = true
end function

function hs_async_invokeReactionHandler(callback as dynamic, value as dynamic) as dynamic
    if type(callback) = "roAssociativeArray"
        return hs_closure_call(callback, invalid, [value])
    end if
    return callback(value)
end function

function hs_async_enqueueObserver(observer as dynamic, isError as boolean, value as dynamic) as void
    if observer = invalid then return
    kind = observer.kind
    if kind = "reaction"
        hs_async_enqueue({ kind: "reaction", observer: observer, isError: isError, value: value })
    else if kind = "awaiter"
        hs_async_enqueue({ kind: "awaiter", observer: observer, state: observer.state, isError: isError, value: value })
    else if kind = "promise-adoption"
        hs_async_enqueue({ kind: "promise-adoption", observer: observer, isError: isError, value: value })
    else if kind = "state-adoption"
        hs_async_enqueue({ kind: "state-adoption", observer: observer, state: observer.state, isError: isError, value: value })
    end if
end function

' Register reactions, direct awaiters, and internal adoption observers in one
' sequence. A late observer of an already-settled Promise is still queued.
function hs_async_registerObserver(p as dynamic, observer as dynamic) as void
    ' Every observer consumes or forwards rejection responsibility.
    p.__hsObserved = true
    if p.state = "pending"
        p.__hsObservers.push(observer)
    else if p.state = "rejected"
        hs_async_enqueueObserver(observer, true, p.reason)
    else
        hs_async_enqueueObserver(observer, false, p.value)
    end if
end function

function hs_async_promiseThen(onFulfilled = invalid as dynamic, onRejected = invalid as dynamic) as dynamic
    child = hs_async_newPromise()
    reaction = {
        kind: "reaction"
        child: child
        onFulfilled: onFulfilled
        onRejected: onRejected
    }
    hs_async_registerObserver(m, reaction)
    return child
end function

function hs_async_promiseIsObserved(p as dynamic) as boolean
    if p = invalid then return false
    if p.__hsObserved = true then return true
    if p.onRejectedCallbacks <> invalid
        if p.onRejectedCallbacks.count() > 0 then return true
    end if
    observers = p.__hsObservers
    if observers = invalid then return false
    for each observer in observers
        if observer <> invalid and observer.kind = "reaction" then return true
    end for
    return false
end function

function hs_async_queueUnhandledCheck(p as dynamic) as void
    if p = invalid then return
    if p.__hsUnhandledCheckQueued then return
    p.__hsUnhandledCheckQueued = true
    hs_async_enqueue({ kind: "unhandled-check", promise: p })
end function

function hs_async_runUnhandledCheck(job as dynamic) as void
    p = job.promise
    job.promise = invalid
    if p = invalid then return
    if p.__hsUnhandledReported then return
    if p.state <> "rejected" then return
    if hs_async_promiseIsObserved(p) then return

    p.__hsUnhandledReported = true
    reason = p.reason
    p = invalid
    print "[hs_async] possible unhandled rejection in async function: " ; reason
    reason = invalid
end function

function hs_async_promiseResolve(value = invalid as dynamic) as void
    if m.__hsLocked then return
    if m.state <> "pending" then return
    m.__hsLocked = true
    hs_async_promiseAdoptOrFulfill(m, value)
end function

function hs_async_promiseReject(reason = invalid as dynamic) as void
    if m.__hsLocked then return
    if m.state <> "pending" then return
    m.__hsLocked = true
    hs_async_promiseSettle(m, true, reason)
end function

function hs_async_promiseAdoptOrFulfill(p as dynamic, value as dynamic) as void
    if p = invalid then return
    if p.state <> "pending" then return
    if hs_async_isSamePromise(p, value)
        hs_async_promiseSettle(p, true, hs_error("TypeError: Promise cannot resolve itself"))
        return
    end if

    if hs_async_isThenable(value)
        hs_async_enqueue({ kind: "promise-assimilate", promise: p, value: value, thenMethod: value.then })
        return
    end if

    hs_async_promiseSettle(p, false, value)
end function

function hs_async_runPromiseAssimilate(job as dynamic) as void
    p = job.promise
    value = job.value
    thenMethod = job.thenMethod
    job.promise = invalid
    job.value = invalid
    job.thenMethod = invalid
    if p = invalid then return
    if p.state <> "pending" then return
    if value.__hsAsyncPromise = true
        observer = { kind: "promise-adoption", promise: p, ready: false }
        hs_async_registerObserver(value, observer)
        return
    end if

    if not hs_async_trackThenable(p, value)
        hs_async_promiseSettle(p, true, hs_error("TypeError: Promise cannot resolve itself"))
        return
    end if
    adoption = { promise: p, ready: false }
    resolveCb = hs_function_create(hs_async_promiseAdoptResolveRaw, adoption, invalid, true, invalid, true, 6)
    rejectCb = hs_function_create(hs_async_promiseAdoptRejectRaw, adoption, invalid, true, invalid, true, 6)
    adoptionError = invalid
    value.__hsAsyncThen = thenMethod
    try
        value.__hsAsyncThen(resolveCb, rejectCb)
    catch e
        adoptionError = e
    end try
    value.Delete("__hsAsyncThen")
    if adoptionError <> invalid
        hs_async_completePromiseAdoption(adoption, true, adoptionError)
    end if
end function

' Public state is committed before any queued observer can run. References are
' detached from the Promise first so callbacks cannot be retained after settle.
function hs_async_promiseSettle(p as dynamic, isError as boolean, value as dynamic) as void
    if p = invalid then return
    if p.state <> "pending" then return
    p.__hsLocked = true
    if isError
        p.state = "rejected"
        p.reason = value
        p.value = invalid
    else
        p.state = "fulfilled"
        p.value = value
        p.reason = invalid
    end if

    observers = p.__hsObservers
    fulfilledCallbacks = p.onFulfilledCallbacks
    rejectedCallbacks = p.onRejectedCallbacks
    if p.__hsAwaitChain <> invalid then p.Delete("__hsAwaitChain")
    p.__hsObservers = []
    p.__hsWaiters = []
    p.onFulfilledCallbacks = []
    p.onRejectedCallbacks = []

    if observers <> invalid
        for each observer in observers
            hs_async_enqueueObserver(observer, isError, value)
        end for
    end if

    callbacks = fulfilledCallbacks
    unusedCallbacks = rejectedCallbacks
    if isError
        callbacks = rejectedCallbacks
        unusedCallbacks = fulfilledCallbacks
    end if
    if unusedCallbacks <> invalid
        for each unusedCb in unusedCallbacks
            hs_closure_recycle_if_owned(unusedCb)
        end for
    end if
    if callbacks <> invalid
        for each callback in callbacks
            hs_async_enqueue({ kind: "legacy-callback", callback: callback, value: value })
        end for
    end if
    if isError
        if hs_async_isDebug() then hs_async_queueUnhandledCheck(p)
    end if
end function

function hs_async_runReaction(job as dynamic) as void
    reaction = job.observer
    value = job.value
    isError = job.isError
    job.observer = invalid
    job.value = invalid
    if reaction = invalid then return

    child = reaction.child
    onFulfilled = reaction.onFulfilled
    onRejected = reaction.onRejected
    handler = onFulfilled
    unusedHandler = onRejected
    if isError
        handler = onRejected
        unusedHandler = onFulfilled
    end if
    reaction.child = invalid
    reaction.onFulfilled = invalid
    reaction.onRejected = invalid
    if unusedHandler <> invalid
        hs_closure_recycle_if_owned(unusedHandler)
        unusedHandler = invalid
    end if
    if child = invalid
        hs_closure_recycle_if_owned(handler)
        return
    end if

    if not hs_async_isReactionHandler(handler)
        if isError
            child.reject(value)
        else
            child.resolve(value)
        end if
        return
    end if

    handlerError = invalid
    result = invalid
    try
        result = hs_async_invokeReactionHandler(handler, value)
    catch e
        handlerError = e
    end try
    hs_closure_recycle_if_owned(handler)
    handler = invalid
    if handlerError <> invalid
        child.reject(handlerError)
    else
        child.resolve(result)
    end if
end function

function hs_async_runLegacyCallback(job as dynamic) as void
    callback = job.callback
    value = job.value
    job.callback = invalid
    job.value = invalid
    if not hs_async_isReactionHandler(callback) then return
    try
        hs_async_invokeReactionHandler(callback, value)
    catch e
        hs_closure_recycle_if_owned(callback)
        throw e
    end try
    hs_closure_recycle_if_owned(callback)
end function

function hs_async_runAwaiter(job as dynamic) as void
    observer = job.observer
    value = job.value
    isError = job.isError
    job.observer = invalid
    job.value = invalid
    if observer = invalid then return
    if observer.ready then return
    observer.ready = true
    s = observer.state
    observer.state = invalid
    if s = invalid then return
    s.__hsWaiter = invalid
    s.__hsOnResolved = invalid
    s.__hsOnRejected = invalid
    s.__hsAwaitChain = invalid
    if s.__hsSettled then return
    if s.__hsResumePending then return
    if isError
        s.__hsError = value
        s.__hsResumeValue = invalid
    else
        s.__hsResumeValue = value
        s.__hsError = invalid
    end if
    s.__hsResumeIsError = isError
    s.__hsResumePending = true
    ' The awaiter's observer job is its continuation slot in the unified FIFO.
    ' Driving here prevents later observers from overtaking it while retaining
    ' the scheduler boundary and job-level error isolation.
    hs_async_drive(s)
end function

function hs_async_runPromiseAdoptionObserver(job as dynamic) as void
    observer = job.observer
    value = job.value
    isError = job.isError
    job.observer = invalid
    job.value = invalid
    if observer = invalid then return
    if observer.ready then return
    observer.ready = true
    p = observer.promise
    observer.promise = invalid
    if p = invalid then return
    if isError
        hs_async_promiseSettle(p, true, value)
    else
        hs_async_promiseAdoptOrFulfill(p, value)
    end if
end function

function hs_async_completePromiseAdoption(adoption as dynamic, isError as boolean, value as dynamic) as void
    if adoption = invalid then return
    if adoption.ready then return
    adoption.ready = true
    p = adoption.promise
    adoption.promise = invalid
    if p = invalid then return
    if isError
        hs_async_promiseSettle(p, true, value)
    else
        hs_async_promiseAdoptOrFulfill(p, value)
    end if
end function

function hs_async_promiseAdoptResolveRaw(adoption as dynamic, args as dynamic) as dynamic
    hs_async_completePromiseAdoption(adoption, false, args[0])
    return invalid
end function

function hs_async_promiseAdoptRejectRaw(adoption as dynamic, args as dynamic) as dynamic
    hs_async_completePromiseAdoption(adoption, true, args[0])
    return invalid
end function

' Fast-path result construction for async functions with no awaits. Every
' async invocation returns a fresh promise; when v is promise-like, the new
' promise adopts its eventual state instead of leaking v's identity.
function hs_async_resolved(v as dynamic) as dynamic
    p = hs_async_newPromise()
    if not hs_async_isThenable(v)
        p.__hsLocked = true
        p.state = "fulfilled"
        p.value = v
        return p
    end if

    adoptionState = {
        __hsPromise: p
        __hsResult: v
        __hsSettled: false
    }
    hs_async_settle(adoptionState)
    return p
end function

function hs_async_rejected(e as dynamic) as dynamic
    p = hs_async_newPromise()
    p.reject(e)
    return p
end function

' Mark one suspended state ready and enqueue its continuation. The pending bit
' is the state-level once guard; bridge/internal waiter records add a lifetime
' guard so a hostile thenable cannot resume the same await after it was driven.
function hs_async_readyState(s as dynamic, isError as boolean, value as dynamic) as boolean
    if s = invalid then return false
    if s.__hsSettled then return false
    if s.__hsResumePending then return false
    if isError
        s.__hsError = value
        s.__hsResumeValue = invalid
    else
        s.__hsResumeValue = value
        s.__hsError = invalid
    end if
    s.__hsResumeIsError = isError
    s.__hsResumePending = true
    hs_async_enqueue({ kind: "drive", state: s })
    return true
end function

function hs_async_readyWaiter(waiter as dynamic, isError as boolean, value as dynamic) as void
    if waiter = invalid then return
    if waiter.ready then return
    waiter.ready = true
    s = waiter.state
    waiter.state = invalid
    if s = invalid then return
    s.__hsWaiter = invalid
    s.__hsOnResolved = invalid
    s.__hsOnRejected = invalid
    if isError
        s.__hsAwaitChain = invalid
        hs_async_readyState(s, true, value)
    else
        ' A legacy HsPromise can fulfill with another Promise without adopting
        ' it. Re-enter await assimilation, but never the state-machine driver.
        hs_async_awaitValue(s, value)
    end if
end function

' Scheduler-aware async Promises record direct awaiters beside reactions and
' adoption observers, preserving their exact mixed registration order.
function hs_async_addInternalWaiter(s as dynamic, v as dynamic) as void
    waiter = { kind: "awaiter", state: s, ready: false }
    s.__hsWaiter = waiter
    hs_async_registerObserver(v, waiter)
end function

' Attach queued resume callbacks to a pending legacy thenable.
function hs_async_subscribe(s as dynamic, v as dynamic) as void
    waiter = { state: s, ready: false }
    s.__hsWaiter = waiter
    s.__hsOnResolved = hs_function_create(hs_async_onResolvedRaw, waiter, invalid, false, invalid, true, 6)
    s.__hsOnRejected = hs_function_create(hs_async_onRejectedRaw, waiter, invalid, false, invalid, true, 6)
    subscribeError = invalid
    try
        v.then(s.__hsOnResolved, s.__hsOnRejected)
    catch e
        subscribeError = e
    end try
    if subscribeError <> invalid
        hs_async_readyWaiter(waiter, true, subscribeError)
    end if
end function

function hs_async_onResolvedRaw(waiter as dynamic, args as dynamic) as dynamic
    hs_async_readyWaiter(waiter, false, args[0])
    return invalid
end function

function hs_async_onRejectedRaw(waiter as dynamic, args as dynamic) as dynamic
    hs_async_readyWaiter(waiter, true, args[0])
    return invalid
end function

' Region lookup: which catch-handler block protects the CURRENT step.
' Returns -1 when the step is not inside any async-lowered try region.
function hs_async_handlerForStep(s as dynamic) as integer
    regions = s.__hsRegions
    if regions = invalid then return -1
    stepId = s.__hsStep
    if stepId < 0 or stepId >= regions.count() then return -1
    return regions[stepId]
end function

' Use the function selected before suspension even if target[key] changed.
' A plain method still needs the original receiver as m.
function hs_async_invokeMember(target as dynamic, fn as dynamic, args as object, invoke as function) as dynamic
    if type(fn) = "roAssociativeArray" then return hs_closure_call(fn, invalid, args)
    target.__hsAsyncMember = fn
    try
        result = invoke(target, args)
    catch caught
        target.Delete("__hsAsyncMember")
        throw caught
    end try
    target.Delete("__hsAsyncMember")
    return result
end function

function hs_async_invokeStep(s as dynamic) as integer
    ctx = s.__hsThis
    prev = ctx.Lookup("__hsAsyncStepFn")
    ctx.__hsAsyncStepFn = s.__hsStepFn
    try
        rc = ctx.__hsAsyncStepFn(s)
    catch e
        if prev <> invalid
            ctx.__hsAsyncStepFn = prev
        else
            ctx.Delete("__hsAsyncStepFn")
        end if
        throw e
    end try
    if prev <> invalid
        ctx.__hsAsyncStepFn = prev
    else
        ctx.Delete("__hsAsyncStepFn")
    end if
    return rc
end function

' Release invocation-only references once a state machine settles. Keep
' __hsPromise so the wrapper can return it after a synchronous drive.
function hs_async_releaseState(s as dynamic) as void
    s.__hsStepFn = invalid
    s.__hsThis = invalid
    s.__hsRegions = invalid
    s.__hsAwaited = invalid
    s.__hsYielded = invalid
    s.__hsGenerator = invalid
    s.__hsResumeValue = invalid
    s.__hsError = invalid
    s.__hsOnResolved = invalid
    s.__hsOnRejected = invalid
    s.__hsAwaitChain = invalid
    if s.__hsWaiter <> invalid
        s.__hsWaiter.state = invalid
        s.__hsWaiter = invalid
    end if
end function

' Route an error to the protecting catch block, or reject the result promise.
' Returns true when driving should continue (a handler took the error).
function hs_async_dispatchError(s as dynamic, err as dynamic) as boolean
    handler = hs_async_handlerForStep(s)
    if handler >= 0
        s.__hsError = err
        s.__hsStep = handler
        return true
    end if
    if s.__hsIsGenerator = true
        hs_async_genComplete(s, true, err)
        return false
    end if
    s.__hsSettled = true
    p = s.__hsPromise
    hs_async_releaseState(s)
    p.reject(err)
    return false
end function

' Process an awaited value by arranging exactly one queued resume. Returns 1
' for every path because every await is a scheduler boundary.
function hs_async_awaitValue(s as dynamic, v as dynamic) as integer
    s.__hsResumePending = false
    while hs_async_isThenable(v)
        if not hs_async_trackThenable(s, v)
            s.__hsAwaitChain = invalid
            hs_async_readyState(s, true, hs_error("TypeError: Promise cannot resolve itself"))
            return 1
        end if
        if v.__hsAsyncPromise = true
            if v.state = "fulfilled"
                v = v.value
            else if v.state = "rejected"
                v.__hsObserved = true
                s.__hsAwaitChain = invalid
                hs_async_readyState(s, true, v.reason)
                return 1
            else
                hs_async_addInternalWaiter(s, v)
                return 1
            end if
        else if v.state = "fulfilled"
            ' Legacy HsPromise.resolve does not assimilate Promise values, so
            ' unwrap settled chains here before queueing one continuation.
            v = v.value
        else if v.state = "rejected"
            s.__hsAwaitChain = invalid
            hs_async_readyState(s, true, v.reason)
            return 1
        else
            hs_async_subscribe(s, v)
            return 1
        end if
    end while
    s.__hsAwaitChain = invalid
    hs_async_readyState(s, false, v)
    return 1
end function

' The async trampoline. The initial call runs synchronously until the first
' await; every resumed await runs only from a queued drive job. Never throws:
' synchronous errors reject the result promise (JS async semantics).
function hs_async_drive(s as dynamic) as void
    if s.__hsSettled then return
    if s.__hsDriving then return
    s.__hsDriving = true
    while true
        if s.__hsResumePending
            s.__hsResumePending = false
            if s.__hsGenAwaitingReturn = true
                s.__hsGenAwaitingReturn = false
                if s.__hsResumeIsError
                    s.__hsResumeIsError = false
                    if not hs_async_dispatchError(s, s.__hsError)
                        s.__hsDriving = false
                        return
                    end if
                else
                    retVal = s.__hsResumeValue
                    s.__hsResumeValue = invalid
                    handler = hs_async_handlerForStep(s)
                    if handler >= 0
                        s.__hsError = { __hsFinallyReturn: true, value: retVal }
                        s.__hsStep = handler
                    else
                        s.__hsDriving = false
                        hs_async_genComplete(s, false, retVal)
                        return
                    end if
                end if
            else if s.__hsResumeIsError
                s.__hsResumeIsError = false
                s.__hsYieldPending = false
                if not hs_async_dispatchError(s, s.__hsError)
                    s.__hsDriving = false
                    return
                end if
            else if s.__hsYieldPending = true
                s.__hsYieldPending = false
                yieldedVal = s.__hsResumeValue
                s.__hsResumeValue = invalid
                req = s.__hsGenCurrent
                s.__hsGenCurrent = invalid
                s.__hsGenState = "suspendedYield"
                s.__hsDriving = false
                if req <> invalid
                    req.promise.resolve({ value: yieldedVal, done: false })
                end if
                hs_async_genProcessNext(s)
                return
            end if
        end if
        hasStepError = false
        stepError = invalid
        rc = 0
        try
            rc = hs_async_invokeStep(s)
        catch e
            hasStepError = true
            stepError = e
        end try
        if hasStepError
            if not hs_async_dispatchError(s, stepError)
                s.__hsDriving = false
                return
            end if
        else if rc = 0
            s.__hsDriving = false
            if s.__hsIsGenerator = true
                hs_async_genComplete(s, false, s.__hsResult)
            else
                hs_async_settle(s)
            end if
            return
        else if rc < 0
            if not hs_async_dispatchError(s, s.__hsError)
                s.__hsDriving = false
                return
            end if
        else if rc = 2
            v = s.__hsYielded
            s.__hsYielded = invalid
            s.__hsYieldPending = true
            s.__hsAwaitChain = []
            if hs_async_awaitValue(s, v) <> 0
                s.__hsDriving = false
                return
            end if
        else
            v = s.__hsAwaited
            s.__hsAwaited = invalid
            s.__hsAwaitChain = []
            if hs_async_awaitValue(s, v) <> 0
                s.__hsDriving = false
                return
            end if
        end if
    end while
end function

' Settle the result promise with __hsResult, adopting returned promises
' (HsPromise.resolve never unwraps, so adoption must happen here).
function hs_async_settle(s as dynamic) as void
    if s.__hsSettled then return
    r = s.__hsResult
    if hs_async_isThenable(r)
        if hs_async_isSamePromise(s.__hsPromise, r) or (r.__hsAsyncPromise <> true and not hs_async_trackThenable(s, r))
            s.__hsSettled = true
            s.__hsPromise.reject(hs_error("TypeError: Promise cannot resolve itself"))
            hs_async_releaseState(s)
            return
        end if

        if r.__hsAsyncPromise = true
            observer = { kind: "state-adoption", state: s, ready: false }
            hs_async_registerObserver(r, observer)
            return
        end if

        ' Legacy HsPromise.then may invoke callbacks synchronously even when
        ' already settled. The bridge callbacks only enqueue adoption jobs.
        adoption = { state: s, ready: false }
        resolveCb = hs_function_create(hs_async_adoptResolveRaw, adoption, invalid, true, invalid, true, 6)
        rejectCb = hs_function_create(hs_async_adoptRejectRaw, adoption, invalid, true, invalid, true, 6)
        adoptionError = invalid
        try
            r.then(resolveCb, rejectCb)
        catch e
            adoptionError = e
        end try
        if adoptionError <> invalid
            hs_async_queueAdoption(adoption, true, adoptionError)
        end if
        return
    end if
    s.__hsSettled = true
    s.__hsPromise.resolve(r)
    hs_async_releaseState(s)
end function

function hs_async_runStateAdoptionObserver(job as dynamic) as void
    observer = job.observer
    value = job.value
    isError = job.isError
    job.observer = invalid
    job.value = invalid
    if observer = invalid then return
    if observer.ready then return
    observer.ready = true
    s = observer.state
    observer.state = invalid
    if s = invalid then return
    if s.__hsSettled then return
    if isError
        s.__hsSettled = true
        s.__hsPromise.reject(value)
        hs_async_releaseState(s)
    else
        s.__hsResult = value
        hs_async_settle(s)
    end if
end function

function hs_async_queueAdoption(adoption as dynamic, isError as boolean, value as dynamic) as void
    if adoption = invalid then return
    if adoption.ready then return
    adoption.ready = true
    s = adoption.state
    adoption.state = invalid
    if s = invalid then return
    if isError
        hs_async_enqueue({ kind: "adopt-reject", state: s, value: value })
    else
        hs_async_enqueue({ kind: "adopt-resolve", state: s, value: value })
    end if
end function

function hs_async_adoptResolveRaw(adoption as dynamic, args as dynamic) as dynamic
    hs_async_queueAdoption(adoption, false, args[0])
    return invalid
end function

function hs_async_adoptRejectRaw(adoption as dynamic, args as dynamic) as dynamic
    hs_async_queueAdoption(adoption, true, args[0])
    return invalid
end function

function hs_async_runAdoptResolve(job as dynamic) as void
    s = job.state
    if s = invalid then return
    if s.__hsSettled then return
    s.__hsResult = job.value
    hs_async_settle(s)
end function

function hs_async_runAdoptReject(job as dynamic) as void
    s = job.state
    if s = invalid then return
    if s.__hsSettled = false
        s.__hsSettled = true
        s.__hsPromise.reject(job.value)
        hs_async_releaseState(s)
    end if
end function

' Async generator & for-await-of runtime helpers
function hs_async_createGenerator(thisContext as dynamic, stepFn as dynamic) as dynamic
    s = {
        __hsStep: 0
        __hsStepFn: stepFn
        __hsThis: thisContext
        __hsRegions: invalid
        __hsAwaited: invalid
        __hsYielded: invalid
        __hsYieldPending: false
        __hsResumeValue: invalid
        __hsResumePending: false
        __hsResumeIsError: false
        __hsError: invalid
        __hsResult: invalid
        __hsDriving: false
        __hsSettled: false
        __hsOnResolved: invalid
        __hsOnRejected: invalid
        __hsWaiter: invalid
        __hsAwaitChain: invalid
        __hsIsGenerator: true
        __hsGenState: "suspendedStart"
        __hsGenQueue: []
        __hsGenCurrent: invalid
        __hsGenAwaitingReturn: false
    }
    g = {
        __hsAsyncGenerator: true
        __hsGenState: s
    }
    g["next"] = hs_async_genNext
    g["return"] = hs_async_genReturn
    g["throw"] = hs_async_genThrow
    s.__hsGenerator = g
    return s
end function

function hs_async_genNext(value = invalid as dynamic) as dynamic
    return hs_async_genEnqueueRequest(m.__hsGenState, "next", value)
end function

function hs_async_genReturn(value = invalid as dynamic) as dynamic
    return hs_async_genEnqueueRequest(m.__hsGenState, "return", value)
end function

function hs_async_genThrow(err = invalid as dynamic) as dynamic
    return hs_async_genEnqueueRequest(m.__hsGenState, "throw", err)
end function

function hs_async_genWrapDoneRaw(promise as dynamic, args as dynamic) as dynamic
    if promise <> invalid then promise.resolve({ value: args[0], done: true })
    return invalid
end function

function hs_async_genRejectDoneRaw(promise as dynamic, args as dynamic) as dynamic
    if promise <> invalid then promise.reject(args[0])
    return invalid
end function

function hs_async_genResolveDone(promise as dynamic, value as dynamic) as void
    if not hs_async_isThenable(value)
        promise.resolve({ value: value, done: true })
        return
    end if
    adopted = hs_async_resolved(value)
    onFulfilled = hs_function_create(hs_async_genWrapDoneRaw, promise, invalid, true, invalid, true, 6)
    onRejected = hs_function_create(hs_async_genRejectDoneRaw, promise, invalid, true, invalid, true, 6)
    adopted.then(onFulfilled, onRejected)
end function

function hs_async_genSettleCompletedRequest(req as dynamic) as void
    if req = invalid then return
    if req.kind = "throw"
        req.promise.reject(req.value)
    else if req.kind = "return"
        hs_async_genResolveDone(req.promise, req.value)
    else
        req.promise.resolve({ value: invalid, done: true })
    end if
end function

function hs_async_genDrainCompletedQueue(s as dynamic) as void
    queue = s.__hsGenQueue
    if queue = invalid then return
    s.__hsGenQueue = []
    for each req in queue
        hs_async_genSettleCompletedRequest(req)
    end for
end function

function hs_async_genComplete(s as dynamic, isError as boolean, val as dynamic) as void
    s.__hsGenState = "completed"
    s.__hsSettled = true
    s.__hsYieldPending = false
    s.__hsGenAwaitingReturn = false
    req = s.__hsGenCurrent
    s.__hsGenCurrent = invalid
    hs_async_releaseState(s)
    if req <> invalid
        if isError
            req.promise.reject(val)
        else
            hs_async_genResolveDone(req.promise, val)
        end if
    end if
    hs_async_genDrainCompletedQueue(s)
end function

function hs_async_genEnqueueRequest(s as dynamic, kind as string, value as dynamic) as dynamic
    p = hs_async_newPromise()
    if s = invalid
        if kind = "throw"
            p.reject(value)
        else
            p.resolve({ value: invalid, done: true })
        end if
        return p
    end if
    req = { kind: kind, value: value, promise: p }
    if s.__hsGenState = "completed"
        hs_async_genSettleCompletedRequest(req)
        return p
    end if
    s.__hsGenQueue.push(req)
    if s.__hsGenCurrent = invalid
        hs_async_genProcessNext(s)
    end if
    return p
end function

function hs_async_genProcessNext(s as dynamic) as void
    if s = invalid then return
    if s.__hsGenCurrent <> invalid then return
    if s.__hsGenQueue = invalid or s.__hsGenQueue.count() = 0 then return

    req = s.__hsGenQueue.shift()
    if s.__hsGenState = "completed"
        hs_async_genSettleCompletedRequest(req)
        hs_async_genDrainCompletedQueue(s)
        return
    end if

    s.__hsGenCurrent = req
    kind = req.kind

    if s.__hsGenState = "suspendedStart"
        if kind = "next"
            s.__hsGenState = "executing"
            s.__hsResumeValue = invalid
            hs_async_drive(s)
        else if kind = "return"
            hs_async_genComplete(s, false, req.value)
        else
            hs_async_genComplete(s, true, req.value)
        end if
        return
    end if

    if kind = "next"
        s.__hsGenState = "executing"
        s.__hsResumeValue = req.value
        hs_async_drive(s)
    else if kind = "return"
        if hs_async_isThenable(req.value)
            s.__hsGenState = "executing"
            s.__hsGenAwaitingReturn = true
            s.__hsAwaitChain = []
            hs_async_awaitValue(s, req.value)
        else
            handler = hs_async_handlerForStep(s)
            if handler >= 0
                s.__hsGenState = "executing"
                s.__hsError = { __hsFinallyReturn: true, value: req.value }
                s.__hsStep = handler
                hs_async_drive(s)
            else
                hs_async_genComplete(s, false, req.value)
            end if
        end if
    else
        s.__hsGenState = "executing"
        if hs_async_dispatchError(s, req.value)
            hs_async_drive(s)
        end if
    end if
end function

function hs_async_getIterator(iterable as dynamic) as dynamic
    if type(iterable) <> "roAssociativeArray"
        throw hs_error("TypeError: value is not async iterable")
    end if
    if iterable.__hsAsyncGenerator = true
        return iterable
    end if
    if iterable.DoesExist("next")
        nextFn = iterable.Lookup("next")
        if hs_isFunction(nextFn) or (type(nextFn) = "roAssociativeArray" and nextFn.__hsClosure = true)
            return iterable
        end if
    end if
    throw hs_error("TypeError: value is not async iterable")
end function

function hs_async_iterNext(iter as dynamic) as dynamic
    if type(iter) <> "roAssociativeArray"
        throw hs_error("TypeError: async iterator is not an object")
    end if
    if iter.__hsAsyncGenerator = true
        return hs_async_genEnqueueRequest(iter.__hsGenState, "next", invalid)
    end if
    nextFn = iter.Lookup("next")
    if not (hs_isFunction(nextFn) or (type(nextFn) = "roAssociativeArray" and nextFn.__hsClosure = true))
        throw hs_error("TypeError: async iterator has no callable next method")
    end if
    return hs_async_invokeMember(iter, nextFn, [], function(target as dynamic, args as object) as dynamic
        return target.__hsAsyncMember()
    end function)
end function

function hs_async_iterClose(iter as dynamic) as dynamic
    if type(iter) <> "roAssociativeArray" then return invalid
    if iter.__hsAsyncGenerator = true
        return hs_async_genEnqueueRequest(iter.__hsGenState, "return", invalid)
    end if
    if not iter.DoesExist("return") then return invalid
    retFn = iter.Lookup("return")
    if retFn = invalid then return invalid
    if not (hs_isFunction(retFn) or (type(retFn) = "roAssociativeArray" and retFn.__hsClosure = true))
        throw hs_error("TypeError: async iterator return is not callable")
    end if
    return hs_async_invokeMember(iter, retFn, [], function(target as dynamic, args as object) as dynamic
        return target.__hsAsyncMember()
    end function)
end function

' __HS_ASYNC_RUNTIME_END__

'+++++++++++++++++++++++++++++++++++++++++++++++++++++++++++++
'++ JSON methods
'+++++++++++++++++++++++++++++++++++++++++++++++++++++++++++++

function hs_JSON_parse(json as string, reviver = invalid as dynamic)
    return ParseJson(json)
end function

function hs_core_loadJson(path as string)
    ' ? " LOADING JSON FROM " path
    text = ReadAsciiFile(path)
    ' ? " TEXT IS " text
    if text <> invalid
        return ParseJson(text)
    else
        return invalid
    end if
end function

function hs_JSON_stringify(value as dynamic, replacer = invalid as dynamic, space = invalid as dynamic, useSafeStringify = false as boolean)
    if useSafeStringify
        ' BrightScript's FormatJson doesn't properly escape quotes in strings
        ' We need to manually escape quotes before calling FormatJson for test framework compatibility
        escapedValue = hs_JSON_escapeQuotes(value)
        return FormatJson(escapedValue, 512)
    else
        ' Match native JavaScript and real Roku: FormatJson throws on circular references
        return FormatJson(value, 512)
    end if
end function

function hs_JSON_escapeQuotes(value as dynamic) as dynamic
    ' Initialize visited array and call internal helper
    visited = []
    return hs_JSON_escapeQuotesInternal(value, visited, 0)
end function

function hs_JSON_handleCircularRefs(value as dynamic) as dynamic
    ' Initialize visited array and call internal helper for circular ref detection only
    visited = []
    return hs_JSON_handleCircularRefsInternal(value, visited, 0)
end function

' Internal helper function with cycle detection
function hs_JSON_escapeQuotesInternal(value as dynamic, visited as dynamic, depth as integer) as dynamic
    ' Maximum depth to prevent stack overflow - lower for JSON to prevent hangs
    maxDepth = 20

    if type(value) = "roString" or type(value) = "String"
        ' Escape quotes in strings: " becomes \"
        return value.replace(chr(34), "\" + chr(34))
    else if type(value) = "roArray"
        ' Check for circular reference
        isCircular = false
        for each visitedObj in visited
            if m.__hs_roUtils.IsSameObject(value, visitedObj)
                isCircular = true
                exit for
            end if
        end for

        ' Fallback heuristic for polyfill - more aggressive for JSON
        if not isCircular and depth > 5
            ' At moderate depth, likely circular or too complex for JSON
            isCircular = true
        end if

        if isCircular
            ' Return null for circular references (JSON-safe)
            return invalid
        end if

        ' Check depth limit
        if depth >= maxDepth
            return invalid
        end if

        ' Add to visited array
        visited.push(value)

        ' Recursively process arrays
        result = []
        for each item in value
            itemResult = hs_JSON_escapeQuotesInternal(item, visited, depth + 1)
            result.Push(itemResult)
        end for

        ' Remove from visited array before returning
        if visited.count() > 0
            visited.pop()
        end if

        return result
    else if type(value) = "roAssociativeArray"
        ' Check for circular reference
        isCircular = false
        for each visitedObj in visited
            if m.__hs_roUtils.IsSameObject(value, visitedObj)
                isCircular = true
                exit for
            end if
        end for

        ' Fallback heuristic for polyfill - more aggressive for JSON
        if not isCircular and depth > 5
            ' At moderate depth, likely circular or too complex for JSON
            isCircular = true
        end if

        if isCircular
            ' Return null for circular references (JSON-safe)
            return invalid
        end if

        ' Check depth limit
        if depth >= maxDepth
            return invalid
        end if

        ' Add to visited array
        visited.push(value)

        ' Recursively process associative arrays
        result = {}
        for each key in value
            escapedKey = hs_JSON_escapeQuotesInternal(key, visited, depth + 1)
            escapedValue = hs_JSON_escapeQuotesInternal(value[key], visited, depth + 1)
            ' Only add if key is valid (not circular)
            if escapedKey <> invalid
                result[escapedKey] = escapedValue
            end if
        end for

        ' Remove from visited array before returning
        if visited.count() > 0
            visited.pop()
        end if

        return result
    else
        ' For other types (numbers, booleans, invalid), return as-is
        return value
    end if
end function

' Internal helper function for circular reference detection without quote escaping
function hs_JSON_handleCircularRefsInternal(value as dynamic, visited as dynamic, depth as integer) as dynamic
    ' Maximum depth to prevent stack overflow - lower for JSON to prevent hangs
    maxDepth = 20

    if type(value) = "roString" or type(value) = "String"
        ' Return strings as-is (no quote escaping needed)
        return value
    else if type(value) = "roArray"
        ' Check for circular reference
        isCircular = false
        for each visitedObj in visited
            if m.__hs_roUtils.IsSameObject(value, visitedObj)
                isCircular = true
                exit for
            end if
        end for

        ' Fallback heuristic for polyfill - more aggressive for JSON
        if not isCircular and depth > 5
            ' At moderate depth, likely circular or too complex for JSON
            isCircular = true
        end if

        if isCircular
            ' Return null for circular references (JSON-safe)
            return invalid
        end if

        ' Check depth limit
        if depth >= maxDepth
            return invalid
        end if

        ' Add to visited array
        visited.push(value)

        ' Recursively process arrays
        result = []
        for each item in value
            itemResult = hs_JSON_handleCircularRefsInternal(item, visited, depth + 1)
            result.Push(itemResult)
        end for

        ' Remove from visited array before returning
        if visited.count() > 0
            visited.pop()
        end if

        return result
    else if type(value) = "roAssociativeArray"
        ' Check for circular reference
        isCircular = false
        for each visitedObj in visited
            if m.__hs_roUtils.IsSameObject(value, visitedObj)
                isCircular = true
                exit for
            end if
        end for

        ' Fallback heuristic for polyfill - more aggressive for JSON
        if not isCircular and depth > 5
            ' At moderate depth, likely circular or too complex for JSON
            isCircular = true
        end if

        if isCircular
            ' Return null for circular references (JSON-safe)
            return invalid
        end if

        ' Check depth limit
        if depth >= maxDepth
            return invalid
        end if

        ' Add to visited array
        visited.push(value)

        ' Recursively process associative arrays
        result = {}
        for each key in value
            ' Keys should be strings, but recursively check them too
            safeKey = hs_JSON_handleCircularRefsInternal(key, visited, depth + 1)
            safeValue = hs_JSON_handleCircularRefsInternal(value[key], visited, depth + 1)
            ' Only add if key is valid (not circular)
            if safeKey <> invalid
                result[safeKey] = safeValue
            end if
        end for

        ' Remove from visited array before returning
        if visited.count() > 0
            visited.pop()
        end if

        return result
    else
        ' For other types (numbers, booleans, invalid), return as-is
        return value
    end if
end function

'+++++++++++++++++++++++++++++++++++++++++++++++++++++++++++++
'++ Object methods
'+++++++++++++++++++++++++++++++++++++++++++++++++++++++++++++

function hs_object_keys(obj as dynamic) as dynamic
    if (hs_isAACompatible(obj))
        result = []
        for each key in obj
            result.push(key)
        end for
        return result
    else
        return []
    end if
end function

' Normalizes the RHS of a transpiled `for...in` for BrightScript `for each`.
' - roAssociativeArray: returned unchanged (live key iteration / delete-during-loop semantics).
' - roSGNode: roAssociativeArray from getFields() (field names as keys; not identical to JS for-in).
' - String: array of index strings "0".."n-1" (matches common for-in-over-string tests).
' - invalid or anything else: empty AA (zero iterations, no crash).
function hs_for_in_rhs(value as dynamic) as dynamic
    if value = invalid then return {}
    t = type(value)
    if t = "roAssociativeArray" then return value
    if t = "roSGNode" then
        fields = value.getFields()
        if fields = invalid then return {}
        return fields
    end if
    if hs_isString(value) then
        indices = []
        lenVal = Len(value)
        for i = 0 to lenVal - 1
            indices.push(hs_toString(i))
        end for
        return indices
    end if
    return {}
end function

function hs_object_values(obj as dynamic) as dynamic
    ' Check if the input is an associative array
    if type(obj) <> "roAssociativeArray"
        throw hs_error("TypeError: Object.values called on non-object")
    end if

    ' Extract values from the associative array
    values = []
    for each key in obj
        values.push(obj[key])
    end for

    return values
end function

function hs_object_entries(obj as dynamic) as dynamic
    if type(obj) <> "roAssociativeArray"
        throw hs_error("TypeError: Object.entries called on non-object")
    end if

    entries = []
    for each key in obj
        entries.push([key, obj[key]])
    end for

    return entries
end function

function hs_getEnumKeys(enumName as string) as dynamic

    if m.__hs_enums[enumName] <> invalid
        keys = m.__hs_enums[enumName].keys()
        ' Sort keys to ensure consistent order
        keys.sort()
        return keys
    end if
    return []
end function

function hs_getEnumValues(enumName as string) as dynamic

    if m.__hs_enums[enumName] <> invalid
        keys = m.__hs_enums[enumName].keys()
        keys.sort()
        values = []
        for each key in keys
            values.push(m.__hs_enums[enumName][key])
        end for
        return values
    end if
    return []
end function

function hs_getEnumEntries(enumName as string) as dynamic

    if m.__hs_enums[enumName] <> invalid
        entries = []
        for each key in m.__hs_enums[enumName]
            entries.push([key, m.__hs_enums[enumName][key]])
        end for
        return entries
    end if
    return []
end function

function hs_object_assign(target as dynamic, sources as dynamic) as dynamic
    ' Validate target
    targetType = type(target)
    if targetType <> "roAssociativeArray" and targetType <> "roSGNode"
        throw hs_error("TypeError: Object.assign called on non-object:" + targetType)
    end if

    sourcesType = type(sources)
    ' Null/undefined sources do nothing
    if sources = invalid then return target

    ' Process each source (we assume transpiler passes sources one at a time)
    if sourcesType = "roAssociativeArray"
        ' Associative array: copy keys
        if targetType = "roSGNode"
            target.update(sources)
        else
            target.append(sources)
        end if

    else if sourcesType = "roArray"
        ' Array: copy numeric keys ("0", "1", etc.)
        newAA = {}
        idx = 0
        for each item in sources
            newAA[str(idx).trim()] = item
            idx = idx + 1
        end for
        if targetType = "roSGNode"
            target.update(newAA, true)
        else
            target.append(newAA)
        end if

    else
        throw hs_error("TypeError: Object.assign called with invalid source type")
    end if

    return target
end function


function hs_object_create(proto as dynamic, propertiesObject = invalid as dynamic) as dynamic
    if proto <> invalid and type(proto) <> "roAssociativeArray"
        throw hs_error("TypeError: Object prototype may only be an Object or null")
    end if

    newObj = {}
    newObj["___proto__"] = proto

    if propertiesObject <> invalid and type(propertiesObject) = "roAssociativeArray"
        hs_object_defineProperties(newObj, propertiesObject)
    end if

    return newObj
end function

function hs_object_defineProperty(obj as dynamic, prop as string, descriptor as dynamic) as dynamic
    if type(obj) <> "roAssociativeArray"
        throw hs_error("TypeError: Object.defineProperty called on non-object")
    end if

    ' Simple implementation, ignoring writable, enumerable, configurable for now
    if descriptor.value <> invalid
        obj[prop] = descriptor["value"]
    end if

    return obj
end function

function hs_object_defineProperties(obj as dynamic, props as dynamic) as dynamic
    if type(obj) <> "roAssociativeArray"
        throw hs_error("TypeError: Object.defineProperties called on non-object")
    end if

    for each prop in props
        hs_object_defineProperty(obj, prop, props[prop])
    end for

    return obj
end function

function hs_object_freeze(obj as dynamic) as dynamic
    ' BrightScript does not support immutability, so this is a no-op
    return obj
end function

function hs_object_getOwnPropertyDescriptor(obj as dynamic, prop as string) as dynamic
    if type(obj) <> "roAssociativeArray"
        throw hs_error("TypeError: Object.getOwnPropertyDescriptor called on non-object")
    end if

    descriptor = {}
    if hs_isAACompatible(obj.prop)
        'TODO these are all hardcoded for now
        descriptor["value"] = obj[prop]
        descriptor["writable"] = true
        descriptor["enumerable"] = true
        descriptor["configurable"] = true
    end if

    return descriptor
end function

function hs_object_getOwnPropertyDescriptors(obj as dynamic) as dynamic
    if type(obj) <> "roAssociativeArray"
        throw hs_error("TypeError: Object.getOwnPropertyDescriptors called on non-object")
    end if

    descriptors = {}
    for each key in obj
        descriptors[key] = hs_object_getOwnPropertyDescriptor(obj, key)
    end for

    return descriptors
end function


function hs_object_getOwnPropertyNames(obj as dynamic) as dynamic
    if type(obj) <> "roAssociativeArray"
        throw hs_error("TypeError: Object.getOwnPropertyNames called on non-object")
    end if

    names = []
    for each key in obj
        names.push(key)
    end for

    return names
end function

function hs_object_getPrototypeOf(obj as dynamic) as dynamic
    if type(obj) <> "roAssociativeArray"
        throw hs_error("TypeError: Object.getPrototypeOf called on non-object")
    end if

    if obj["___proto__"] <> invalid
        return obj["___proto__"]
    end if

    return invalid
end function

function hs_object_setPrototypeOf(obj as dynamic, proto as dynamic) as dynamic
    if type(obj) <> "roAssociativeArray"
        throw hs_error("TypeError: Object.setPrototypeOf called on non-object")
    end if

    obj["___proto__"] = proto
    return obj
end function

function hs_object_is(value1 as dynamic, value2 as dynamic) as boolean
    'TODO may need to improve upon this due to type coercion
    'TODO introduce efficiency hint here
    return hs_equal(value1, value2)
end function

function hs_object_isExtensible(obj as dynamic) as boolean
    ' BrightScript does not support non-extensible objects, so always return true
    return true
end function

function hs_object_isFrozen(obj as dynamic) as boolean
    ' BrightScript does not support immutability, so always return false
    return false
end function

function hs_object_isSealed(obj as dynamic) as boolean
    ' BrightScript does not support sealed objects, so always return false
    return false
end function

function hs_object_preventExtensions(obj as dynamic) as dynamic
    ' BrightScript does not support non-extensible objects, so this is a no-op
    return obj
end function

function hs_object_seal(obj as dynamic) as dynamic
    ' BrightScript does not support sealed objects, so this is a no-op
    return obj
end function

'+++++++++++++++++++++++++++++++++++++++++++++++++++++++++++++
'++ Spread support
'+++++++++++++++++++++++++++++++++++++++++++++++++++++++++++++

function hs_spread_array_into_object(baseObject as dynamic, arr as dynamic)
    for i = 0 to arr.count() - 1
        baseObject[i.ToStr()] = arr[i] ' Add array elements to object using array index as key
    end for
    return baseObject
end function

' function hs_spread_object(baseObject as dynamic, additionalProps as dynamic)
'     for each prop in additionalProps
'         ' ? " SPREADING " prop
'         hs_deep_merge(baseObject, prop)
'     end for
'     return baseObject
' end function

function hs_spread_object(baseObject as dynamic, additionalProps as dynamic)
    result = {}

    ' Spread each "additionalProps" object in order
    for each prop in additionalProps
        if type(prop) = "roArray"
            hs_spread_array_into_object(result, prop)
        else if type(prop) = "roString" or type(prop) = "String"
            hs_spread_string_into_object(result, prop)
        else if type(prop) = "roAssociativeArray"
            for each key in prop
                result[key] = prop[key] ' Shallow merge
            end for
        end if
    end for

    ' Finally spread baseObject (overrides everything)
    if type(baseObject) = "roArray"
        hs_spread_array_into_object(result, baseObject)
    else if type(baseObject) = "roString" or type(baseObject) = "String"
        hs_spread_string_into_object(result, baseObject)
    else if type(baseObject) = "roAssociativeArray"
        for each key in baseObject
            result[key] = baseObject[key]
        end for
    end if

    return result
end function


function hs_shallow_merge(baseObject as dynamic, additionalProps as dynamic) as dynamic
    if type(baseObject) <> "roAssociativeArray"
        baseObject = {}
    end if
    if type(additionalProps) <> "roAssociativeArray"
        return hs_ordered_spread_object([baseObject, additionalProps])
    end if
    for each key in additionalProps
        baseObject[key] = additionalProps[key]
    end for
    return baseObject
end function

' Build an associative array from a supported iterable of [key, value] pairs
' (roArray, hs_Map, hs_Set, or hs_Iterator). Keys are converted to strings via hs_toString.
function hs_object_from_entries(entries as dynamic, caseSensitive = false as boolean) as dynamic
    if entries = invalid
        throw hs_error("TypeError: Object.fromEntries requires an iterable of [key, value] entries")
    end if
    list = invalid
    if type(entries) = "roArray"
        list = entries
    else if hs_isAACompatible(entries)
        if entries.constructorName = "hs_Map"
            list = entries.entriesArray()
        else if entries.constructorName = "hs_Iterator"
            list = entries.toArray()
        else if entries.constructorName = "hs_Set"
            list = entries.valuesArray()
        end if
    end if
    if type(list) <> "roArray"
        throw hs_error("TypeError: Object.fromEntries requires an iterable of [key, value] entries")
    end if

    result = {}
    seen = {}
    if caseSensitive
        result.SetModeCaseSensitive()
        seen.SetModeCaseSensitive()
    end if
    orderedKeys = []
    hasDuplicate = false
    for each pair in list
        if type(pair) <> "roArray" or pair.count() < 2
            throw hs_error("TypeError: Object.fromEntries entry must be a [key, value] pair")
        end if
        rawKey = pair[0]
        if hs_isString(rawKey)
            key = rawKey
        else
            key = hs_toString(rawKey)
        end if
        seenKey = "k:" + key
        if seen.doesExist(seenKey)
            hasDuplicate = true
        else
            seen[seenKey] = true
            orderedKeys.push(key)
        end if
        result[key] = pair[1]
    end for
    if hasDuplicate
        ordered = {}
        if caseSensitive
            ordered.SetModeCaseSensitive()
        end if
        for each key in orderedKeys
            ordered[key] = result[key]
        end for
        return ordered
    end if
    return result
end function

' Allocate a case-sensitive associative array for TypeScript records and case-distinct literals.
' SetModeCaseSensitive() runs before any key insertion as required by Roku ifAssociativeArray.
function hs_create_record(pairs = invalid as dynamic) as object
    result = {}
    result.SetModeCaseSensitive()
    if pairs <> invalid
        i = 0
        count = pairs.count()
        while i + 1 < count
            key = pairs[i]
            if not hs_isString(key)
                key = hs_toString(key)
            end if
            result[key] = pairs[i + 1]
            i = i + 2
        end while
    end if
    return result
end function

' Five to eight static string keys. Omitted pairs have invalid keys, but a provided value can be invalid.
function hs_create_medium_record(k1, v1, k2, v2, k3, v3, k4, v4, k5, v5, k6 = invalid, v6 = invalid, k7 = invalid, v7 = invalid, k8 = invalid, v8 = invalid) as object
    result = {}
    result.SetModeCaseSensitive()
    result[k1] = v1
    result[k2] = v2
    result[k3] = v3
    result[k4] = v4
    result[k5] = v5
    if k6 <> invalid then result[k6] = v6
    if k7 <> invalid then result[k7] = v7
    if k8 <> invalid then result[k8] = v8
    return result
end function

' More than eight compile-time string keys, still case-sensitive.
function hs_create_static_record(pairs as object) as object
    result = {}
    result.SetModeCaseSensitive()
    for i = 0 to pairs.count() - 1 step 2
        result[pairs[i]] = pairs[i + 1]
    end for
    return result
end function

' Static keys arrive as strings. Only an omitted key can be invalid.
function hs_create_small_record(k1, v1, k2 = invalid, v2 = invalid, k3 = invalid, v3 = invalid, k4 = invalid, v4 = invalid) as object
    result = {}
    result.SetModeCaseSensitive()
    result[k1] = v1
    if k2 <> invalid then result[k2] = v2
    if k3 <> invalid then result[k3] = v3
    if k4 <> invalid then result[k4] = v4
    return result
end function

function hs_copy_spread_object(source) as object
    if type(source) <> "roAssociativeArray" then return hs_ordered_spread_object([source])
    ' Only append to a fresh object. The source can contain a field named append.
    result = {}
    result.append(source)
    return result
end function

function hs_override_object(result, k1, v1, k2 = invalid, v2 = invalid) as object
    result[k1] = v1
    if k2 <> invalid then result[k2] = v2
    return result
end function

function hs_ordered_spread_object(mergeItems as dynamic, caseSensitive = false as boolean) as dynamic
    result = {}
    if caseSensitive
        result.SetModeCaseSensitive()
    end if

    ' Merge each item in order
    for each item in mergeItems
        if type(item) = "roArray"
            hs_spread_array_into_object(result, item)
        else if type(item) = "roString" or type(item) = "String"
            hs_spread_string_into_object(result, item)
        else if type(item) = "roAssociativeArray"
            ' Use shallow merge for objects
            for each key in item
                result[key] = item[key]
            end for
        end if
    end for

    return result
end function

function hs_deep_merge(baseObject as dynamic, additionalProps as dynamic) as dynamic
    ' Cache type of additionalProps once
    propType = type(additionalProps)

    ' Check if additionalProps is a string and treat it like an array of characters
    if propType = "roString" or propType = "String"
        return hs_spread_string_into_object(baseObject, additionalProps)
    end if

    ' Early exit for invalid types
    if propType <> "roAssociativeArray" and propType <> "roArray"
        return baseObject
    end if

    ' Early array spread check
    if propType = "roArray"
        ' Ensure baseObject is an associative array before spreading
        if type(baseObject) <> "roAssociativeArray"
            baseObject = {}
        end if
        return hs_spread_array_into_object(baseObject, additionalProps)
    end if

    ' Ensure baseObject is an associative array for regular merge
    if type(baseObject) <> "roAssociativeArray"
        baseObject = {}
    end if

    ' Regular deep merge logic for associative arrays
    for each key in additionalProps
        ' ? "DEEP MERGE KEY " key
        if type(baseObject[key]) = "roAssociativeArray" and type(additionalProps[key]) = "roAssociativeArray" and additionalProps[key]._hid = invalid
            ' ? " RECURSING " key
            baseObject[key] = hs_deep_merge(baseObject[key], additionalProps[key])
        else
            ' ? " DOES NOT NEED RECURSE "
            baseObject[key] = additionalProps[key]
        end if
    end for

    return baseObject
end function

function hs_spread_string_into_object(baseObject as dynamic, str as dynamic) as dynamic
    for i = 0 to len(str) - 1
        baseObject[i.ToStr()] = mid(str, i + 1, 1) ' Add each character of the string as a key-value pair
    end for
    return baseObject
end function

' Use the generic spread for other iterables crossing a typed boundary.
function hs_copy_array(source as dynamic) as object
    if type(source) <> "roArray" then return hs_spread_array(["§H1", source])
    result = []
    result.append(source)
    ' Native Append skips unassigned indices. Slice materializes them as invalid.
    if result.count() <> source.count() then return hs_array_slice(source)
    return result
end function

' Only mutate the fresh destination of an array literal.
function hs_append_array(target as object, source as dynamic) as object
    if type(source) <> "roArray"
        target.append(hs_spread_array(["§H1", source]))
        return target
    end if
    startPos = target.count()
    target.append(source)
    if target.count() <> startPos + source.count()
        ' Rewrite just the compacted suffix, including any missing slots.
        for i = 0 to source.count() - 1
            target[startPos + i] = source[i]
        end for
    end if
    return target
end function

function hs_push_item(target as object, item as dynamic) as object
    target.push(item)
    return target
end function

function hs_spread_array(baseArray as dynamic) as dynamic
    resultArray = []
    isSpreading = false

    for each element in baseArray
        if isSpreading then
            if type(element) = "roArray"
                resultArray.append(element)
            else if hs_isString(element)
                ' Split returns a dense character array, including for empty strings.
                resultArray.append(element.split(""))
            else
                ' Sets are runtime wrappers; spread their values, not their AA fields.
                iterable = element
                if hs_isAACompatible(element) and element.constructorName = "hs_Set"
                    iterable = element.valuesArray()
                end if
                for each subElement in iterable
                    resultArray.push(subElement)
                end for
            end if
            isSpreading = false ' Reset spreading state
        else if hs_isString(element) and element = "§H1" then
            ' Mark that the next element should be spread
            isSpreading = true
        else
            ' Normal element, just push it to the result array
            resultArray.push(element)
        end if
    end for

    return resultArray
end function


'+++++++++++++++++++++++++++++++++++++++++++++++++++++++++++++
'++ String method
'+++++++++++++++++++++++++++++++++++++++++++++++++++++++++++++

'Instance methods

function hs_string_toString(str as dynamic, radix = invalid as dynamic) as dynamic
    return hs_toString(str, radix, true)
end function

function hs_string_trim(str as dynamic) as dynamic
    if str = invalid
        return invalid
    end if

    return str.trim()
end function

function hs_string_toLowerCase(str as dynamic) as dynamic
    if str = invalid
        return invalid
    end if


    return LCase(str)
end function

function hs_string_toUpperCase(str as dynamic) as dynamic
    if str = invalid
        return invalid
    end if

    return UCase(str)
end function

function hs_string_padStart(str as dynamic, targetLength as dynamic, padString = " " as string) as dynamic
    if str = invalid
        return invalid
    end if

    if targetLength <= len(str)
        return str
    end if

    padLength = targetLength - len(str)
    padCount = padLength / len(padString)
    padRemainder = padLength mod len(padString)

    result = ""
    for i = 0 to padCount - 1
        result = result + padString
    end for
    result = result + mid(padString, 1, padRemainder) + str

    return result
end function

function hs_string_padEnd(str as dynamic, targetLength as dynamic, padString = " " as string) as dynamic
    if str = invalid
        return invalid
    end if

    if targetLength <= len(str)
        return str
    end if

    padLength = targetLength - len(str)
    padCount = padLength / len(padString)
    padRemainder = padLength mod len(padString)

    result = str
    for i = 0 to padCount - 1
        result = result + padString
    end for
    result = result + mid(padString, 1, padRemainder)

    return result
end function

function hs_string_repeat(str as dynamic, count as dynamic) as dynamic
    if str = invalid
        return invalid
    end if

    result = ""
    for i = 0 to count - 1
        result = result + str
    end for
    return result
end function

function hs_string_trimStart(str as dynamic) as dynamic
    if str = invalid
        return invalid
    end if

    result = str
    while len(result) > 0 and mid(result, 1, 1) = " "
        result = mid(result, 2)
    end while
    return result
end function

function hs_string_trimEnd(str as dynamic) as dynamic
    if str = invalid
        return invalid
    end if

    result = str
    while len(result) > 0 and mid(result, len(result), 1) = " "
        result = left(result, len(result) - 1)
    end while
    return result
end function

' Transpiler helper for string.slice
function hs_string_slice(str as dynamic, startIndex as dynamic, endIndex = invalid) as dynamic
    if str = invalid
        return invalid
    end if

    if startIndex < 0
        startIndex = str.len() + startIndex
    end if

    startIndex = startIndex + 1 ' convert 0-based JS to 1-based Mid

    if endIndex <> invalid
        if endIndex < 0
            endIndex = str.len() + endIndex
        end if
        return Mid(str, startIndex, endIndex - (startIndex - 1))
    else
        return Mid(str, startIndex)
    end if
end function

function hs_string_concat(str as string, rest as dynamic) as string
    if str = invalid
        return invalid
    end if

    ' Coerce rest to string safely
    if rest = invalid then
        return str
    end if

    ' If rest is an array, concatenate all elements to the string
    if hs_isArray(rest)
        for each item in rest
            str = str + hs_toString(item)
        end for
        return str
    end if

    ' For any other type, just append its string representation
    return str + hs_toString(rest)
end function


function hs_string_substring(str as dynamic, startIndex as dynamic, endIndex = invalid) as dynamic
    if str = invalid
        return invalid
    end if

    len = str.len()

    ' JS substring treats negative numbers as 0
    if startIndex < 0 then startIndex = 0
    if endIndex = invalid then
        endIndex = len
    else if endIndex < 0 then
        endIndex = 0
    end if

    ' JS substring swaps if start > end
    if startIndex > endIndex then
        temp = startIndex
        startIndex = endIndex
        endIndex = temp
    end if

    ' Convert to 1-based indexing
    brsStart = startIndex + 1
    brsLength = endIndex - startIndex

    return Mid(str, brsStart, brsLength)
end function

function hs_string_includes(str as dynamic, search as string, position = 0 as dynamic) as boolean
    if str = invalid
        return invalid
    end if

    return instr(position + 1, str, search) > 0
end function

function hs_string_endsWith(str as dynamic, search as string, endPosition = invalid as dynamic) as boolean
    if str = invalid
        return false
    end if

    strLen = Len(str)
    searchLen = Len(search)

    if searchLen > strLen
        return false
    end if

    if endPosition <> invalid
        endPos = endPosition
        if endPos > strLen
            endPos = strLen
        else if endPos < 0
            endPos = 0
        end if
        if searchLen > endPos
            return false
        end if
        startPos = endPos - searchLen + 1
        return Mid(str, startPos, searchLen) = search
    end if

    startPos = strLen - searchLen + 1
    return Mid(str, startPos, searchLen) = search
end function

function hs_string_startsWith(str as dynamic, search as string, position = 0 as dynamic) as boolean
    if str = invalid
        return false
    end if

    strLen = Len(str)
    searchLen = Len(search)

    if searchLen > strLen
        return false
    end if

    if position < 0
        position = 0
    end if
    if position + searchLen > strLen
        return false
    end if

    return Mid(str, position + 1, searchLen) = search
end function

function hs_string_indexOf(str as dynamic, search as string, position = 0 as dynamic) as dynamic
    if str = invalid then return invalid

    if not hs_isNumber(position) then position = 0
    if position < 0 then position = 0
    if position > str.len() then position = str.len()
    position = Fix(position)

    if search = "" then return position
    return str.Instr(position, search)
end function

function hs_string_lastIndexOf(str as dynamic, search as string, position = invalid as dynamic) as dynamic
    if str = invalid
        return invalid
    end if

    strLen = len(str)
    searchLen = len(search)

    if position = invalid
        if searchLen = 1
            ' Instr and Mid use one-based positions. Check the final two characters
            ' first to avoid repeated probes for dense matches near the end.
            if strLen < 2 then return Instr(1, str, search) - 1
            if Instr(strLen - 1, str, search) > 0
                if Mid(str, strLen, 1) = search then return strLen - 1
                return strLen - 2
            end if

            ' hit is a known match and nothing matches beyond upper. Search the
            ' upper half with native Instr, rounding up so each step shrinks the range.
            hit = Instr(1, str, search)
            if hit = 0 then return -1
            upper = strLen - 2
            while hit < upper
                probe = (hit + upper + 1) \ 2
                found = Instr(probe, str, search)
                if found = 0 then upper = probe - 1 else hit = found
            end while
            return hit - 1
        end if
        startPos = strLen
    else if not hs_isNumber(position)
        startPos = strLen
    else if position <> position
        startPos = strLen
    else if position <= 0
        startPos = 0
    else if position >= strLen
        startPos = strLen
    else
        startPos = Fix(position)
    end if

    if searchLen = 0
        return startPos
    end if

    maxStart = strLen - searchLen
    if maxStart < 0
        return -1
    end if
    if startPos > maxStart
        startPos = maxStart
    end if

    ' Iterate backwards from the clamped start position
    for i = startPos + 1 to 1 step -1
        if mid(str, i, searchLen) = search
            return i - 1 ' Return 0-based index
        end if
    end for

    return -1 ' Not found
end function

function hs_string_match(str as dynamic, search as dynamic) as dynamic
    if str = invalid
        return invalid
    end if

    if hs_isString(search)
        ' Remove JavaScript-style forward slash escaping (\/) since BrightScript roRegex doesn't need it
        roRegexPattern = search.replace("\/", "/")
        ' Treat string as a regex pattern with case-insensitive flag (like JS default for string match)'
        regex = CreateObject("roRegex", roRegexPattern, "i")
        match = regex.MatchAll(str)
        if match.Count() > 0
            result = []
            for each item in match
                result.Push(item[0]) ' Only push the full match, not capture groups
            end for
            return result
        end if
        return invalid
    else if type(search) = "roAssociativeArray" and search.constructorName = "hs_Regex"
        ' Handle hs_Regex object
        if search.flags.instr("g") >= 0
            ' Global flag: return all matches as a flat array
            matches = search.matchAll(str)
            if matches.Count() > 0
                return matches ' matchAll already returns an array of full matches
            end if
            return invalid
        else
            ' No global flag: return first match with capture groups
            matchResult = search.match(str)
            if matchResult <> invalid
                ' matchResult is already an array from exec(): [fullMatch, group1, group2, ...]
                ' Return it directly (JavaScript string.match() returns the same array-like object as exec())
                return matchResult
            end if
            return invalid
        end if
    else if type(search) = "roRegex"
        ' Raw roRegex object
        match = search.MatchAll(str)
        if match.Count() > 0
            result = []
            for each item in match
                result.Push(item[0]) ' Only full match, not capture groups
            end for
            return result
        end if
        return invalid
    else
        ' Invalid search parameter
        return invalid
    end if
end function

function hs_string_replaceCallback(str as string, search as dynamic, callback as dynamic, replaceAll = false as boolean) as string
    result = ""
    cursor = 0
    try
        if hs_isString(search)
            while cursor <= str.len()
                position = str.instr(cursor, search)
                if position < 0 then exit while
                value = hs_closure_call(callback, invalid, [search, position, str])
                result += str.mid(cursor, position - cursor) + hs_toString(value)
                cursor = position + search.len()
                if not replaceAll then exit while
                if search = ""
                    if cursor = str.len()
                        hs_closure_recycle_if_owned(callback)
                        return result
                    end if
                    result += str.mid(cursor, 1)
                    cursor++
                end if
            end while
            hs_closure_recycle_if_owned(callback)
            return result + str.mid(cursor)
        end if
        if type(search) <> "roAssociativeArray" or search.constructorName <> "hs_Regex"
            hs_closure_recycle_if_owned(callback)
            return str
        end if
        marker = chr(1) + chr(2)
        while str.instr(marker) >= 0
            marker = chr(1) + marker
        end while
        if replaceAll or search.global
            marked = search.roRegex.ReplaceAll(str, marker)
        else
            marked = search.roRegex.Replace(str, marker)
        end if
        parts = marked.split(marker)
        if parts.count() = 1
            hs_closure_recycle_if_owned(callback)
            return str
        end if
        flags = search.flags.replace("g", "").replace("u", "").replace("y", "")
        pattern = search.pattern.replace("\/", "/")
        for index = 0 to parts.count() - 2
            position = cursor + parts[index].len()
            remaining = str.len() - position
            suffix = ""
            while remaining > 65535
                suffix += "[\s\S]{65535}"
                remaining -= 65535
            end while
            suffix += "[\s\S]{" + remaining.toStr() + "}"
            positioned = CreateObject("roRegex", "(?=" + suffix + "(?![\s\S]))(?:" + pattern + ")", flags)
            args = positioned.Match(str)
            matched = args[0]
            args.push(position)
            args.push(str)
            value = hs_closure_call(callback, invalid, args)
            result += parts[index] + hs_toString(value)
            cursor = position + matched.len()
        end for
        hs_closure_recycle_if_owned(callback)
        return result + parts[parts.count() - 1]
    catch e
        hs_closure_recycle_if_owned(callback)
        throw e
    end try
end function

function hs_string_replace(str as dynamic, search as dynamic, replacement as dynamic) as dynamic
    if str = invalid
        return invalid
    end if

    if hs_typeof(replacement) = "function" then return hs_string_replaceCallback(str, search, replacement)

    if hs_isString(search)
        if search = ""
            ' Special case: empty string search inserts replacement at start
            return replacement + str
        else
            ' String search: replace only first occurrence
            return str.replace(search, replacement)
        end if
    else if type(search) = "roAssociativeArray" and search.constructorName = "hs_Regex"
        if search.flags.instr("g") >= 0
            ' Global flag present: replace all occurrences
            return search.replaceAll(str, replacement)
        else
            ' No global flag: replace first occurrence only
            return search.replace(str, replacement)
        end if
    else
        return str
    end if
end function

function hs_string_replaceAll(str as dynamic, search as dynamic, replace as dynamic) as dynamic
    if str = invalid
        return invalid
    end if

    if hs_typeof(replace) = "function" then return hs_string_replaceCallback(str, search, replace, true)

    if hs_isString(search)
        if search = ""
            ' Special case: empty string search inserts replacement between all chars and at start/end
            result = replace
            for i = 0 to str.len() - 1
                result = result + str.mid(i, 1) + replace
            end for
            return result
        else
            ' String search: manually replace all occurrences
            result = str
            while result.instr(search) >= 0
                result = result.replace(search, replace)
            end while
            return result
        end if
    else if type(search) = "roAssociativeArray" and search.constructorName = "hs_Regex"
        ' hs_Regex object: use its replaceAll method (all occurrences)
        return search.replaceAll(str, replace)
    else
        return str
    end if
end function

'+++++++++++++++++++++++++++++++++++++++++++++++++++++++++++++
'++ Array instance methods
'+++++++++++++++++++++++++++++++++++++++++++++++++++++++++++++

' Returns the array as is (akin to Array.entries, though simplified here)
function hs_array_entries(array as dynamic) as dynamic
    if array = invalid then return invalid
    return array
end function

' Maps each element in the array through the callback function and returns a new array
function hs_array_map(array as dynamic, callback as dynamic, thisArg = invalid as dynamic) as dynamic
    if array = invalid
        hs_closure_recycle_if_owned(callback)
        return invalid
    end if
    result = []
    count = array.count() - 1

    if type(callback) = "Function"
        for i = 0 to count
            'assume constructor function type
            result.push(callback(array[i]))
        end for
        return result
    end if

    try
        for i = 0 to count
            result.push(hs_closure_call(callback, thisArg, [array[i], i, array]))
        end for
    catch e
        hs_closure_recycle_if_owned(callback)
        throw e
    end try
    hs_closure_recycle_if_owned(callback)
    return result
end function

' Filters the array by applying the callback function and returns a new array of elements that pass the test
function hs_array_filter(array as dynamic, callback as dynamic, thisArg = invalid as dynamic) as dynamic
    if array = invalid
        hs_closure_recycle_if_owned(callback)
        return invalid
    end if
    result = []

    count = array.count() - 1
    if type(callback) = "Function"
        'assume constructor function type
        for i = 0 to count
            if callback(array[i]) then
                result.push(array[i])
            end if
        end for
        return result
    end if
    ' Callback is a function pointer
    try
        for i = 0 to count
            if hs_truthy(hs_closure_call(callback, thisArg, [array[i], i, array])) then
                result.push(array[i])
            end if
        end for
    catch e
        hs_closure_recycle_if_owned(callback)
        throw e
    end try
    hs_closure_recycle_if_owned(callback)
    return result
end function

' Pushes elements onto the array and returns the new length
function hs_array_push(array as dynamic, value as dynamic) as dynamic
    if array = invalid then return invalid
    ' for each item in value
    '     array.push(item)
    ' end for
    array.append(value)
    return array.count()
end function

' Unshifts elements onto the front of the array (variadic) and returns the new length.
' BRS Unshift() takes only one arg and returns Void; this polyfill matches JS behavior.
function hs_array_unshift(array as dynamic, items as dynamic) as dynamic
    if array = invalid then return invalid
    if items = invalid then return array.count()
    ' Add in reverse order so [a,b,c] becomes [a,b,c,...existing]
    for i = items.count() - 1 to 0 step -1
        array.unshift(items[i])
    end for
    return array.count()
end function

' Reduces the array to a single value by applying the callback function to each element
function hs_array_reduce(array as dynamic, callback as dynamic, initialValue = invalid as dynamic, thisArg = invalid as dynamic) as dynamic
    if array = invalid
        hs_closure_recycle_if_owned(callback)
        return invalid
    end if
    accumulator = initialValue
    try
        for i = 0 to array.count() - 1
            accumulator = hs_closure_call(callback, thisArg, [accumulator, array[i], i, array])
        end for
    catch e
        hs_closure_recycle_if_owned(callback)
        throw e
    end try
    hs_closure_recycle_if_owned(callback)
    return accumulator
end function

' Executes the callback for each element in the array (no return value)
function hs_array_forEach(array as dynamic, callback as dynamic, thisArg = invalid as dynamic) as void
    if array = invalid
        hs_closure_recycle_if_owned(callback)
        return
    end if
    try
        for i = 0 to array.count() - 1
            hs_closure_call(callback, thisArg, [array[i], i, array])
        end for
    catch e
        hs_closure_recycle_if_owned(callback)
        throw e
    end try
    hs_closure_recycle_if_owned(callback)
end function

' Finds the first element that passes the callback test and returns it; otherwise, returns invalid
function hs_array_find(array as dynamic, callback as dynamic, thisArg = invalid as dynamic) as dynamic
    if array = invalid
        hs_closure_recycle_if_owned(callback)
        return invalid
    end if
    try
        for i = 0 to array.count() - 1
            if hs_closure_call(callback, thisArg, [array[i], i, array]) then
                found = array[i]
                hs_closure_recycle_if_owned(callback)
                return found
            end if
        end for
    catch e
        hs_closure_recycle_if_owned(callback)
        throw e
    end try
    hs_closure_recycle_if_owned(callback)
    return invalid
end function

' Checks if at least one element in the array passes the callback test; returns true or false
function hs_array_some(array as dynamic, callback as dynamic, thisArg = invalid as dynamic) as dynamic
    if array = invalid
        hs_closure_recycle_if_owned(callback)
        return invalid
    end if
    try
        for i = 0 to array.count() - 1
            if hs_closure_call(callback, thisArg, [array[i], i, array]) then
                hs_closure_recycle_if_owned(callback)
                return true
            end if
        end for
    catch e
        hs_closure_recycle_if_owned(callback)
        throw e
    end try
    hs_closure_recycle_if_owned(callback)
    return false
end function

' Mimics JavaScript's Array.slice()
function hs_array_slice(array as dynamic, start = 0 as dynamic, stopIndex = invalid as dynamic) as dynamic
    if array = invalid then return invalid
    result = []
    arrLength = array.count()

    ' Handle negative start
    if start < 0 then
        start = arrLength + start
        if start < 0 then start = 0
    end if

    ' Handle stopIndex
    if stopIndex = invalid
        endIndex = arrLength
    else
        if stopIndex < 0
            endIndex = arrLength + stopIndex
            if endIndex < 0 then endIndex = 0
        else
            endIndex = stopIndex
        end if
    end if

    ' Prevent going out of bounds
    if endIndex > arrLength then endIndex = arrLength
    if start > endIndex then return result

    ' Copy
    for i = start to endIndex - 1
        result.push(array[i])
    end for

    return result
end function

' Mimics JavaScript's Array.splice()
function hs_array_splice(arr as dynamic, start as dynamic, deleteCount = invalid as dynamic, items = [] as dynamic) as dynamic
    if arr = invalid then return invalid
    removed = []
    if start < 0
        start = arr.count() + start
    end if
    if start < 0
        start = 0
    else if start > arr.count()
        start = arr.count()
    end if
    if deleteCount = invalid
        deleteCount = arr.count() - start
    end if
    for i = 0 to deleteCount - 1
        if start < arr.count()
            removed.push(arr[start])
            arr.delete(start)
        end if
    end for
    if items.count() > 0
        newArr = []
        for i = 0 to start - 1
            newArr.push(arr[i])
        end for
        for each item in items
            newArr.push(item)
        end for
        for i = start to arr.count() - 1
            newArr.push(arr[i])
        end for
        arr.clear()
        for each item in newArr
            arr.push(item)
        end for
    end if
    return removed
end function

' Mimics JavaScript's Array.concat()
function hs_array_concat(array as dynamic, other as dynamic) as dynamic
    if array = invalid then return invalid
    result = []
    result.append(array)
    for each item in other
        result.push(item)
    end for
    return result
end function

' Mimics JavaScript's Array.findIndex()
function hs_array_findIndex(array as dynamic, callback as dynamic, thisArg = invalid as dynamic) as dynamic
    if array = invalid
        hs_closure_recycle_if_owned(callback)
        return invalid
    end if
    count = array.count() - 1
    try
        for i = 0 to count
            if hs_closure_call(callback, thisArg, [array[i], i, array])
                hs_closure_recycle_if_owned(callback)
                return i
            end if
        end for
    catch e
        hs_closure_recycle_if_owned(callback)
        throw e
    end try
    hs_closure_recycle_if_owned(callback)
    return -1
end function

' Mimics JavaScript's Array.indexOf()
function hs_array_indexOf(array as dynamic, value as dynamic, start = 0 as dynamic) as dynamic
    if array = invalid then return invalid
    if start < 0
        start = array.count() + start
        if start < 0
            start = 0
        end if
    end if
    for i = start to array.count() - 1
        if hs_equal(array[i], value)
            return i
        end if
    end for
    return -1
end function

' Mimics JavaScript's Array.lastIndexOf()
function hs_array_lastIndexOf(array as dynamic, value as dynamic, start = -1 as dynamic) as dynamic
    if array = invalid then return invalid
    count = array.count()
    if count = 0 then return -1
    if not hs_isNumber(start)
        start = 0
    else if start <> start
        start = 0
    else if start >= count
        start = count - 1
    else if start <= -count - 1
        return -1
    else
        start = Fix(start)
        if start < 0
            start = count + start
            if start < 0
                return -1
            end if
        end if
    end if
    for i = start to 0 step -1
        if hs_equal(array[i], value)
            return i
        end if
    end for
    return -1
end function

function hs_lastIndexOf(target as dynamic, search = invalid as dynamic, fromIndex = "__hs_omitted__" as dynamic) as dynamic
    if target = invalid
        return invalid
    end if
    isOmitted = hs_isString(fromIndex) and fromIndex = "__hs_omitted__"
    if hs_isArray(target)
        if isOmitted
            return hs_array_lastIndexOf(target, search)
        end if
        return hs_array_lastIndexOf(target, search, fromIndex)
    end if
    if hs_isString(target)
        searchStr = search
        if not hs_isString(searchStr)
            searchStr = hs_toString(searchStr)
        end if
        if isOmitted
            return hs_string_lastIndexOf(target, searchStr)
        end if
        return hs_string_lastIndexOf(target, searchStr, fromIndex)
    end if
    return -1
end function

' Array.includes(value) for typed primitives. Indexed reads include sparse slots.
function hs_primitive_includes(array as dynamic, value as dynamic) as dynamic
    if type(array) <> "roArray" then return hs_array_includes(array, value)
    kinds = m.__hs_primitiveTypes
    kind = kinds[type(value)]
    if kind = invalid then return hs_array_includes(array, value)
    for i = 0 to array.count() - 1
        item = array[i]
        if kinds[type(item)] = kind and item = value then return true
    end for
    return false
end function

' Mimics JavaScript's Array.includes()
function hs_array_includes(array as dynamic, value as dynamic, start = 0 as dynamic) as dynamic
    if array = invalid then return invalid
    if start < 0
        start = array.count() + start
    end if
    if start < 0
        start = 0
    else if start >= array.count()
        return false
    end if
    for i = start to array.count() - 1
        if hs_equal(array[i], value)
            return true
        end if
    end for
    return false
end function

' Mimics JavaScript's Array.join()
function hs_array_join(array as dynamic, separator = "," as string) as dynamic
    if array = invalid then return invalid
    n = array.count()
    if n = 0 then return ""
    if type(array) = "roArray"
        ' Join the input directly unless a value needs coercion.
        parts = invalid
        for i = 0 to n - 1
            item = array[i]
            t = type(item)
            if t <> "roString" and t <> "String"
                if parts = invalid
                    ' Copy just the string prefix. Append can skip sparse slots.
                    parts = []
                    for j = 0 to i - 1
                        parts.push(array[j])
                    end for
                end if
                parts.push(hs_toString(item))
            else if parts <> invalid
                parts.push(item)
            end if
        end for
        if parts <> invalid then array = parts
        joined = array.join(separator)
        if joined <> "" or m.__hs_joinsBoxedStrings = true then return joined
    end if
    result = ""
    for i = 0 to n - 1
        result = result + hs_toString(array[i])
        if i < array.count() - 1
            result = result + separator
        end if
    end for
    return result
end function

' Mimics JavaScript's Array.every()
function hs_array_every(array as dynamic, callback as dynamic, thisArg = invalid as dynamic) as dynamic
    if array = invalid
        hs_closure_recycle_if_owned(callback)
        return invalid
    end if
    try
        for i = 0 to array.count() - 1
            if not hs_closure_call(callback, thisArg, [array[i], i, array])
                hs_closure_recycle_if_owned(callback)
                return false
            end if
        end for
    catch e
        hs_closure_recycle_if_owned(callback)
        throw e
    end try
    hs_closure_recycle_if_owned(callback)
    return true
end function

' Mimics JavaScript's Array.flatMap()
function hs_array_flatMap(array as dynamic, callback as dynamic, thisArg = invalid as dynamic) as dynamic
    if array = invalid
        hs_closure_recycle_if_owned(callback)
        return invalid
    end if
    result = []
    count = array.count() - 1
    if type(callback) = "Function"
        ' Assume constructor function type
        for i = 0 to count
            mapped = callback(array[i])
            if type(mapped) = "roArray"
                for each item in mapped
                    result.push(item)
                end for
            else
                result.push(mapped)
            end if
        end for
        return result
    end if
    try
        for i = 0 to count
            mapped = hs_closure_call(callback, thisArg, [array[i], i, array])
            if type(mapped) = "roArray"
                for each item in mapped
                    result.push(item)
                end for
            else
                result.push(mapped)
            end if
        end for
    catch e
        hs_closure_recycle_if_owned(callback)
        throw e
    end try
    hs_closure_recycle_if_owned(callback)
    return result
end function

' Mimics JavaScript's Array.flat()
function hs_array_flat(array as dynamic, depth = 1 as dynamic) as dynamic
    if array = invalid then return invalid
    result = []
    for each item in array
        if type(item) = "roArray" and depth > 0
            flattened = hs_array_flat(item, depth - 1)
            for each subitem in flattened
                result.push(subitem)
            end for
        else
            result.push(item)
        end if
    end for
    return result
end function

' Mimics JavaScript's Array.copyWithin()
function hs_array_copyWithin(array as dynamic, target as dynamic, start as dynamic, endIndex = -1 as dynamic) as dynamic
    if array = invalid then return invalid
    length = array.count()
    if target < 0
        target = length + target
        if target < 0 then target = 0
    else if target > length
        target = length
    end if
    if start < 0
        start = length + start
        if start < 0 then start = 0
    else if start > length
        start = length
    end if
    if endIndex = -1
        endIndex = length
    else if endIndex < 0
        endIndex = length + endIndex
        if endIndex < 0 then endIndex = 0
    else if endIndex > length
        endIndex = length
    end if

    values = []
    count = endIndex - start
    if count < 0 then count = 0
    if count > length - target
        count = length - target
    end if
    for i = 0 to count - 1
        values.push(array[start + i])
    end for
    for i = 0 to values.count() - 1
        if target + i < length
            array[target + i] = values[i]
        end if
    end for
    return array
end function

' Mimics JavaScript's Array.findLast()
function hs_array_findLast(array as dynamic, callback as dynamic, thisArg = invalid as dynamic) as dynamic
    if array = invalid
        hs_closure_recycle_if_owned(callback)
        return invalid
    end if
    try
        for i = array.count() - 1 to 0 step -1
            if hs_closure_call(callback, thisArg, [array[i], i, array]) then
                found = array[i]
                hs_closure_recycle_if_owned(callback)
                return found
            end if
        end for
    catch e
        hs_closure_recycle_if_owned(callback)
        throw e
    end try
    hs_closure_recycle_if_owned(callback)
    return invalid
end function

' Mimics JavaScript's Array.findLastIndex()
function hs_array_findLastIndex(array as dynamic, callback as dynamic, thisArg = invalid as dynamic) as dynamic
    if array = invalid
        hs_closure_recycle_if_owned(callback)
        return invalid
    end if
    try
        for i = array.count() - 1 to 0 step -1
            if hs_closure_call(callback, thisArg, [array[i], i, array]) then
                hs_closure_recycle_if_owned(callback)
                return i
            end if
        end for
    catch e
        hs_closure_recycle_if_owned(callback)
        throw e
    end try
    hs_closure_recycle_if_owned(callback)
    return -1
end function

' Mimics JavaScript's Array.keys() - returns array of indices
function hs_array_keys(array as dynamic) as dynamic
    if array = invalid then return invalid
    result = []
    for i = 0 to array.count() - 1
        result.push(i)
    end for
    return result
end function

' Mimics JavaScript's Array.values() - returns the array itself (values)
function hs_array_values(array as dynamic) as dynamic
    if array = invalid then return invalid
    return array
end function

' Mimics JavaScript's Array.fill()
function hs_array_fill(array as dynamic, value as dynamic, start = 0 as dynamic, endIndex = -1 as dynamic) as dynamic
    if array = invalid then return invalid
    if endIndex = -1
        endIndex = array.count()
    end if
    for i = start to endIndex - 1
        array[i] = value
    end for
    return array
end function

' Mimics JavaScript's Array.sort()
function hs_array_sort(array as dynamic, compareFn = invalid as dynamic) as dynamic
    if array = invalid
        hs_closure_recycle_if_owned(compareFn)
        return invalid
    end if
    result = []
    result.append(array)
    if compareFn <> invalid
        try
            for i = 0 to result.count() - 2
                for j = i + 1 to result.count() - 1
                    comparison = hs_closure_call(compareFn, invalid, [result[i], result[j]])
                    if comparison > 0
                        temp = result[i]
                        result[i] = result[j]
                        result[j] = temp
                    end if
                end for
            end for
        catch e
            hs_closure_recycle_if_owned(compareFn)
            throw e
        end try
        hs_closure_recycle_if_owned(compareFn)
    else
        result.sort()
    end if
    return result
end function

' Mimics JavaScript's Array.reverse()
function hs_array_reverse(array as dynamic) as dynamic
    if array = invalid then return invalid
    array.reverse()
    return array
end function

' Mimics JavaScript's Array.reduceRight()
function hs_array_reduceRight(array as dynamic, callback as dynamic, initialValue = invalid as dynamic, thisArg = invalid as dynamic) as dynamic
    if array = invalid
        hs_closure_recycle_if_owned(callback)
        return invalid
    end if
    accumulator = initialValue
    try
        for i = array.count() - 1 to 0 step -1
            accumulator = hs_closure_call(callback, thisArg, [accumulator, array[i], i, array])
        end for
    catch e
        hs_closure_recycle_if_owned(callback)
        throw e
    end try
    hs_closure_recycle_if_owned(callback)
    return accumulator
end function

' Mimics JavaScript's array.length assignment behavior
' Truncates or extends array to the specified length
function hs_resize_array(array as dynamic, newLength as dynamic) as dynamic
    if array = invalid then
        throw hs_error("TypeError: Cannot set length property of invalid")
    end if

    ' Validate array is actually an array
    if not hs_isArray(array) then
        throw hs_error("TypeError: Cannot set length property of non-array")
    end if

    ' Coerce newLength to integer (truncate, don't round)
    newLengthNum = hs_Number(newLength)
    if hs_isString(newLengthNum) and newLengthNum = "NaN" then
        throw hs_error("RangeError: Invalid array length")
    end if
    ' Truncate to integer (JavaScript behavior: 2.7 -> 2, not 3)
    newLengthInt = Int(newLengthNum)
    if newLengthInt < 0 then
        throw hs_error("RangeError: Invalid array length")
    end if

    currentLength = array.count()

    ' Truncate: remove elements beyond new length
    if newLengthInt < currentLength then
        ' Delete elements from the end
        for i = currentLength - 1 to newLengthInt step -1
            array.delete(i)
        end for
    ' Extend: add invalid elements up to new length
    else if newLengthInt > currentLength then
        ' Add invalid elements (sparse array behavior)
        for i = currentLength to newLengthInt - 1
            array.push(invalid)
        end for
    end if

    return array
end function

'+++++++++++++++++++++++++++++++++++++++++++++++++++++++++++++
'++ Array static methods
'+++++++++++++++++++++++++++++++++++++++++++++++++++++++++++++

' Mimics JavaScript's Array.from()
function hs_staticArray_from(value as dynamic, mapFn = invalid as dynamic, thisArg = invalid as dynamic) as dynamic

    if value = invalid
        throw hs_error("TypeError: Array.from called on non-object")
    end if
    if thisArg <> invalid
        throw hs_error("Array.from: thisArg not supported")
    end if

    ' Initialize the result array
    result = []

    ' Check for array-like objects with length property (e.g., { length: 5 })
    if hs_isAACompatible(value) and value.length <> invalid
        lengthVal = hs_Number(value.length)
        ' Fix: Check if lengthVal is a string before comparing to "NaN"
        ' hs_Number returns either a numeric type (Integer/Float) or the string "NaN"
        ' The <> operator requires matching types, so we must check type first
        lengthValIsString = getInterface(lengthVal, "ifString") <> invalid
        if not lengthValIsString or (lengthValIsString and lengthVal <> "NaN")
            lengthInt = Int(lengthVal)
            if lengthInt >= 0
                ' Handle array-like object with numeric length
                if mapFn <> invalid
                    ' Iterate from 0 to length-1, passing [value, index] to callback
                    ' For { length: N } objects, numeric keys don't exist, so value is always invalid
                    try
                        for i = 0 to lengthInt - 1
                            result.push(hs_closure_call(mapFn, thisArg, [invalid, i]))
                        end for
                    catch e
                        hs_closure_recycle_if_owned(mapFn)
                        throw e
                    end try
                    hs_closure_recycle_if_owned(mapFn)
                    return result
                else
                    ' No mapFn: create array with invalid elements (sparse array behavior)
                    for i = 0 to lengthInt - 1
                        result.push(invalid)
                    end for
                    return result
                end if
            end if
        end if
    end if

    ' Convert input to an array-like structure
    if hs_array_isArray(value)
        iterable = value
    else if hs_isString(value)
        iterable = value.split("") ' Split string into an array of characters
    else if hs_isAACompatible(value) and value.constructorName = "hs_Iterator"
        iterable = value.toArray()
    else if hs_isAACompatible(value) and value.constructorName = "hs_Set"
        iterable = value.valuesArray()
    else if hs_isAACompatible(value) and value.constructorName = "hs_Map"
        iterable = value.entriesArray()
    else if hs_isAACompatible(value)
        iterable = value.keys() ' Get keys of the associative array
    else if type(value) = "roList" or type(value) = "roArray"
        iterable = value
    else
        return []
    end if

    ' Process each element with the mapping function if provided
    if mapFn <> invalid ' map functoin will be a closure!
        ' For arrays and other iterables, we need to track the index
        index = 0
        try
            for each item in iterable
                result.push(hs_closure_call(mapFn, thisArg, [item, index]))
                index = index + 1
            end for
        catch e
            hs_closure_recycle_if_owned(mapFn)
            throw e
        end try
        hs_closure_recycle_if_owned(mapFn)
        return result
    else
        return iterable
    end if

end function

' Mimics JavaScript's Array.isArray()
function hs_staticArray_isArray(value as dynamic) as boolean
    return hs_isArray(value)
end function

' Mimics JavaScript's Array.of()
function hs_staticArray_of(args = [] as dynamic) as dynamic
    result = []
    for each arg in args
        result.push(arg)
    end for
    return result
end function

' Mimics JavaScript's new Array() constructor
' Handles three cases:
' 1. new Array() -> empty array []
' 2. new Array(length) -> sparse array with length slots (when length is non-negative integer)
' 3. new Array(item1, item2, ...) -> array with those items (ALL arguments are elements)
function hs_new_array(args = [] as dynamic) as dynamic
    ' Case 1: No arguments -> return empty array
    if args = invalid or args.count() = 0
        return []
    end if

    ' Case 2: Single argument
    if args.count() = 1
        lengthArg = args[0]

        ' Check if it's a number
        if hs_isNumber(lengthArg)
            ' Check if it's an integer
            if hs_isInteger(lengthArg)
                length = lengthArg
                ' Check if it's non-negative
                if length < 0
                    throw hs_error("RangeError: Invalid array length")
                end if
                ' Create sparse array with length slots filled with invalid
                result = []
                for i = 0 to length - 1
                    result.push(invalid)
                end for
                return result
            else
                ' Non-integer number -> treat as element
                return [lengthArg]
            end if
        else
            ' Non-number -> treat as element
            return [lengthArg]
        end if
    end if

    ' Case 3: Multiple arguments -> ALL arguments are treated as elements
    ' (Even if first is a number, with multiple args it's an element, not a length)
    result = []
    for each arg in args
        result.push(arg)
    end for
    return result
end function

'+++++++++++++++++++++++++++++++++++++++++++++++++++++++++++++
'++ Uint8Array polyfill (maps to roByteArray)
'+++++++++++++++++++++++++++++++++++++++++++++++++++++++++++++

function hs_create_uint8array(input = invalid as dynamic, byteOffset = invalid as dynamic, length = invalid as dynamic) as object
    ba = CreateObject("roByteArray")

    ' Handle JavaScript Uint8Array constructor overloads:
    ' 1. new Uint8Array(length)
    ' 2. new Uint8Array(arrayLike)
    ' 3. new Uint8Array(buffer, byteOffset?, length?)

    if input <> invalid
        ' Case 3: Multiple arguments - treat first arg as buffer (roByteArray)
        ' JavaScript: new Uint8Array(buffer, byteOffset?, length?)
        ' where buffer must be ArrayBuffer (we use roByteArray as equivalent)
        if byteOffset <> invalid or length <> invalid
            if type(input) = "roByteArray"
                ' Create a view/slice of the buffer
                startOffset = 0
                if byteOffset <> invalid then startOffset = byteOffset

                endOffset = input.Count()
                if length <> invalid then endOffset = startOffset + length
                if endOffset > input.Count() then endOffset = input.Count()

                ' Copy the slice
                for i = startOffset to endOffset - 1
                    ba.Push(input[i])
                end for
            else
                ' If first arg is not a roByteArray but we have offset/length,
                ' this is invalid in JavaScript (would throw), but we'll be lenient
                ' and ignore the extra args, treating it as single-arg constructor
                ' This handles edge cases where TypeScript types might not catch it
                if type(input) = "Integer" or type(input) = "roInt"
                    ' Treat as: new Uint8Array(length) - ignore offset/length
                    for i = 0 to input - 1
                        ba.Push(0)
                    end for
                else if type(input) = "String" or type(input) = "roString"
                    ' Treat as: new Uint8Array(string) - ignore offset/length
                    for i = 0 to input.Len() - 1
                        ba.Push(Asc(input.Mid(i, 1)))
                    end for
                else if getInterface(input, "ifArray") <> invalid
                    ' Treat as: new Uint8Array(array-like) - ignore offset/length
                    for each b in input
                        ba.Push(b and &hFF)
                    end for
                end if
            end if
        else
            ' Case 1 & 2: Single argument
            ' Check roByteArray first (before ifArray check, since roByteArray implements ifArray)
            if type(input) = "roByteArray" ' new Uint8Array(existingByteArray)
                ' Copy the byte array
                for i = 0 to input.Count() - 1
                    ba.Push(input[i])
                end for
            else if type(input) = "Integer" or type(input) = "roInt" ' new Uint8Array(length)
                ' Create array of specified length, zero-filled
                for i = 0 to input - 1
                    ba.Push(0)
                end for
            else if type(input) = "String" or type(input) = "roString" ' new Uint8Array(string)
                ' Convert string to byte array (character codes)
                for i = 0 to input.Len() - 1
                    ba.Push(Asc(input.Mid(i, 1)))
                end for
            else if getInterface(input, "ifArray") <> invalid ' new Uint8Array(array-like)
                for each b in input
                    ba.Push(b and &hFF)  ' Mask to single byte
                end for
            end if
        end if
    end if
    return ba
end function

function hs_uint8array_set(target as object, source as dynamic, offset = 0 as integer) as void
    ' Uint8Array.prototype.set(source, offset)
    if type(target) <> "roByteArray" then return
    if getInterface(source, "ifArray") <> invalid then
        for i = 0 to source.Count() - 1
            if offset + i < target.Count() then
                target[offset + i] = source[i] and &hFF
            end if
        end for
    end if
end function

function hs_uint8array_fill(target as object, value as integer, start = 0 as integer, endIndex = invalid as dynamic) as object
    ' Uint8Array.prototype.fill(value, start?, end?)
    if type(target) <> "roByteArray" then return target
    if endIndex = invalid then endIndex = target.Count()
    ' Handle negative indices
    if start < 0 then start = target.Count() + start
    if endIndex < 0 then endIndex = target.Count() + endIndex
    if start < 0 then start = 0
    if endIndex > target.Count() then endIndex = target.Count()
    valueByte = value and &hFF
    for i = start to endIndex - 1
        if i < target.Count() then
            target[i] = valueByte
        end if
    end for
    return target
end function

function hs_uint8array_slice(target as object, startIndex = 0 as integer, endIndex = invalid as dynamic) as object
    ' Uint8Array.prototype.slice(start?, end?) - returns a COPY
    if type(target) <> "roByteArray" then return CreateObject("roByteArray")
    if endIndex = invalid then endIndex = target.Count()
    ' Handle negative indices
    if startIndex < 0 then startIndex = target.Count() + startIndex
    if endIndex < 0 then endIndex = target.Count() + endIndex
    if startIndex < 0 then startIndex = 0
    if endIndex > target.Count() then endIndex = target.Count()
    if startIndex >= endIndex then return CreateObject("roByteArray")
    ' Create a copy
    result = CreateObject("roByteArray")
    for i = startIndex to endIndex - 1
        result.Push(target[i])
    end for
    return result
end function

function hs_uint8array_subarray(target as dynamic, startIndex = 0 as integer, endIndex = invalid as dynamic) as object
    ' Uint8Array.prototype.subarray(start?, end?) - returns a VIEW
    ' Note: BrightScript doesn't support true views, so we create a copy like slice
    ' but maintain the same API semantics as subarray
    if type(target) <> "roByteArray" then return CreateObject("roByteArray")
    if endIndex = invalid then endIndex = target.Count()
    ' Handle negative indices
    if startIndex < 0 then startIndex = target.Count() + startIndex
    if endIndex < 0 then endIndex = target.Count() + endIndex
    if startIndex < 0 then startIndex = 0
    if endIndex > target.Count() then endIndex = target.Count()
    if startIndex >= endIndex then return CreateObject("roByteArray")
    ' Create a copy (BrightScript doesn't support true views)
    result = CreateObject("roByteArray")
    for i = startIndex to endIndex - 1
        result.Push(target[i])
    end for
    return result
end function

'+++++++++++++++++++++++++++++++++++++++++++++++++++++++++++++
'++ Iterators, Map, and Set Classes
'+++++++++++++++++++++++++++++++++++++++++++++++++++++++++++++

function hs_Iterator(values = [])
    snapshot = []
    if values <> invalid
        for each value in values
            snapshot.push(value)
        end for
    end if

    return {
        constructorName: "hs_Iterator",
        values: snapshot,
        index: 0,
        next: function() as dynamic
            if m.index >= m.values.count()
                return { value: invalid, done: true }
            end if

            value = m.values[m.index]
            m.index = m.index + 1
            return { value: value, done: false }
        end function,
        toArray: function() as dynamic
            result = []
            while true
                item = m.next()
                if item.done then exit while
                result.push(item.value)
            end while
            return result
        end function,
    }
end function

function hs_iterable_toArray(value as dynamic) as dynamic
    if value = invalid then return []
    if hs_array_isArray(value) then return value
    if hs_isString(value) then return value.split("")
    if hs_isAACompatible(value) and value.constructorName = "hs_Iterator"
        return value.toArray()
    end if
    if hs_isAACompatible(value) and value.constructorName = "hs_Set"
        return value.valuesArray()
    end if
    if hs_isAACompatible(value) and value.constructorName = "hs_Map"
        return value.entriesArray()
    end if
    return value
end function

function hs_Set(values = [], comparisonType = "simple")
    instance = {
        constructorName: "hs_Set",
        data: [],
        size: 0,
        comparisonType: comparisonType,
        index: {},
        normalizeKey: function(value as dynamic) as dynamic
            if getInterface(value, "ifAssociativeArray") <> invalid
                if value._hid <> invalid
                    return "__IHID__:" + hs_toString(value._hid)
                end if
                if value.__oid <> invalid
                    return "__OID__:" + hs_toString(value.__oid)
                end if
                if value.id <> invalid
                    return "__ID__:" + hs_toString(value.id)
                end if
            end if
            return invalid
        end function,
        init: function(values = [])
            for each value in values
                m.add(value)
            end for
        end function,
        add: function(value as dynamic) as boolean
            key = m.normalizeKey(value)
            if key <> invalid
                if m.index.doesExist(key) then return false
                m.index[key] = true
                m.data.push(value)
                m.size = m.size + 1
                return true
            end if
            ' fallback: legacy behavior
            if not m.has(value)
                m.data.push(value)
                m.size = m.size + 1
                return true
            end if
            return false
        end function,
        has: function(value as dynamic) as boolean
            key = m.normalizeKey(value)
            if key <> invalid
                return m.index.doesExist(key)
            end if
            for each item in m.data
                if m.comparisonType = "compare"
                    if hs_equal(item, value)
                        return true
                    end if
                else
                    if item = value
                        return true
                    end if
                end if
            end for
            return false
        end function,
        delete: function(value as dynamic) as boolean
            key = m.normalizeKey(value)
            if key <> invalid
                if not m.index.doesExist(key) then return false
                ' remove from data array (match by normalized key for any keyed type)
                for i = 0 to m.data.count() - 1
                    item = m.data[i]
                    if m.normalizeKey(item) = key
                        m.data.delete(i)
                        exit for
                    end if
                end for
                m.index.delete(key)
                m.size = m.size - 1
                return true
            end if
            for i = 0 to m.data.count() - 1
                if m.comparisonType = "compare"
                    if hs_equal(m.data[i], value)
                        m.data.delete(i)
                        m.size = m.size - 1
                        return true
                    end if
                else
                    if m.data[i] = value
                        m.data.delete(i)
                        m.size = m.size - 1
                        return true
                    end if
                end if
            end for
            return false
        end function,
        valuesArray: function() as dynamic
            return m.data
        end function,
        keys: function() as dynamic
            return hs_Iterator(m.valuesArray())
        end function,
        values: function() as dynamic
            return hs_Iterator(m.valuesArray())
        end function,
        entries: function() as dynamic
            entriesArray = []
            for each value in m.data
                entriesArray.push([value, value])
            end for
            return hs_Iterator(entriesArray)
        end function,
        forEach: function(callback as dynamic, thisArg = invalid as dynamic) as void
            values = m.valuesArray()
            try
                for each value in values
                    hs_closure_call(callback, thisArg, [value, value, m])
                end for
            catch e
                hs_closure_recycle_if_owned(callback)
                throw e
            end try
            hs_closure_recycle_if_owned(callback)
        end function,
        clear: function()
            m.data = []
            m.index = {}
            m.size = 0
        end function,
    }
    instance.init(values)
    return instance
end function

' Only keys without a framework identity need a reference scan. A miss returns
' the empty string so reads never allocate an ID or retain the lookup object.
function hs_mapReferenceKey(map as object, key as object) as string
    if map.references <> invalid
        for each k in map.references
            if m.__hs_roUtils.IsSameObject(key, map.references[k]) then return k
        end for
    end if
    return ""
end function

function hs_Map(values = [])
    instance = {
        constructorName: "hs_Map",
        data: hs_create_record(),
        size: 0,
        keyIndex: hs_create_record(), ' normalizedKey -> original key
        orderedKeys: [], ' normalized keys in insertion order
        normalizeKey: function(key as dynamic) as string
            ' Prefix all keys so strings cannot shadow AA methods or collide with other types.
            t = type(key)
            if t = "String" or t = "roString" then return "s:" + key
            if instr(1, "roInteger roLongInteger", t) > 0 then return "n:" + key.toStr()
            if t <> "roAssociativeArray" and instr(1, "roFloat roDouble roIntrinsicDouble", t) > 0
                ' Keep integral floats equal to integers without rounding nearby doubles together.
                if key = 0 then return "n:0"
                return "n:" + key.toStr("%.17g")
            end if
            if t = "roAssociativeArray" or getInterface(key, "ifAssociativeArray") <> invalid
                if key._hid <> invalid
                    prefix = "h:"
                    id = key._hid
                else if key.__oid <> invalid
                    prefix = "o:"
                    id = key.__oid
                else if key.id <> invalid
                    prefix = "i:"
                    id = key.id
                else
                    return hs_mapReferenceKey(m, key)
                end if
                idType = type(id)
                if idType = "String" or idType = "roString" then return prefix + id
                if instr(1, "roInteger roLongInteger", idType) > 0 then return prefix + id.toStr()
                return prefix + hs_toString(id)
            end if
            if t = "roArray" then return hs_mapReferenceKey(m, key)
            return "v:" + hs_toString(key)
        end function,

        ' Initialize the map with initial key-value pairs (optional)
        init: function(values) as void
            if values = invalid then return
            for each pair in values
                if hs_isArray(pair)
                    m.set(pair[0], pair[1])
                else if hs_isAACompatible(pair) and pair.doesExist("key") and pair.doesExist("value")
                    m.set(pair.key, pair.value)
                end if
            end for
        end function,

        ' Set a key-value pair in the map
        set: function(key as dynamic, value as dynamic) as void
            k = m.normalizeKey(key)
            if k = ""
                k = "r:" + hs_getNextId()
                if m.references = invalid then m.references = {}
                m.references[k] = key
            end if
            if not m.data.doesExist(k)
                m.size = m.size + 1
                if k = "n:0" then key = 0 ' Iteration exposes +0 even when the first key was -0.
                m.keyIndex[k] = key
                m.orderedKeys.push(k)
            end if
            m.data.addReplace(k, value)
        end function,

        ' Get the value for a given key
        get: function(key as dynamic) as dynamic
            return m.data[m.normalizeKey(key)]
        end function,

        ' Check if the map contains a given key
        has: function(key as dynamic) as boolean
            k = m.normalizeKey(key)
            return m.data.doesExist(k)
        end function,

        ' Delete a key-value pair by key
        delete: function(key as dynamic) as boolean
            k = m.normalizeKey(key)
            if m.data.doesExist(k)
                m.data.delete(k)
                m.keyIndex.delete(k)
                if m.references <> invalid then m.references.delete(k)
                for i = 0 to m.orderedKeys.count() - 1
                    if m.orderedKeys[i] = k
                        m.orderedKeys.delete(i)
                        exit for
                    end if
                end for
                m.size = m.size - 1
                return true
            end if
            return false
        end function,

        ' Internal array snapshots used by compiler-generated loops and public iterators.
        keysArray: function() as dynamic
            result = []
            for each k in m.orderedKeys
                result.push(m.keyIndex[k])
            end for
            return result
        end function,
        valuesArray: function() as dynamic
            valuesArray = []
            for each k in m.orderedKeys
                valuesArray.push(m.data[k])
            end for
            return valuesArray
        end function,
        entriesArray: function() as dynamic
            entriesArray = []
            for each k in m.orderedKeys
                entriesArray.push([m.keyIndex[k], m.data[k]])
            end for
            return entriesArray
        end function,
        keys: function() as dynamic
            return hs_Iterator(m.keysArray())
        end function,
        values: function() as dynamic
            return hs_Iterator(m.valuesArray())
        end function,
        entries: function() as dynamic
            return hs_Iterator(m.entriesArray())
        end function,
        items: function() as dynamic
            itemsArray = []
            for each k in m.orderedKeys
                itemsArray.push({ key: m.keyIndex[k], value: m.data[k] })
            end for
            return itemsArray
        end function,
        forEach: function(callback as dynamic, thisArg = invalid as dynamic) as void
            items = m.items()
            try
                for each item in items
                    hs_closure_call(callback, thisArg, [item.value, item.key, m])
                end for
            catch e
                hs_closure_recycle_if_owned(callback)
                throw e
            end try
            hs_closure_recycle_if_owned(callback)
        end function,

        ' Clear all key-value pairs from the map
        clear: function()
            m.data.clear()
            m.keyIndex.clear()
            m.references = invalid
            m.orderedKeys = []
            m.size = 0
        end function,

    }

    ' Initialize the map with any provided initial key-value pairs
    instance.init(values)
    return instance
end function

'+++++++++++++++++++++++++++++++++++++++++++++++++++++++++++++
'++ Maths
'+++++++++++++++++++++++++++++++++++++++++++++++++++++++++++++

function hs_Math_max2(a as dynamic, b as dynamic) as dynamic
    if a = invalid or b = invalid then return invalid
    if b > a then return b
    return a
end function

function hs_Math_min2(a as dynamic, b as dynamic) as dynamic
    if a = invalid or b = invalid then return invalid
    if b < a then return b
    return a
end function

function hs_Math_max(values as dynamic) as dynamic
    if values = invalid then return invalid
    if values.count() = 0 then return -2147483647 'infinity

    maxVal = values[0]
    if maxVal = invalid then return invalid
    for i = 1 to values.count() - 1
        if values[i] = invalid then return invalid
        if values[i] > maxVal then maxVal = values[i]
    end for
    return maxVal
end function

function hs_Math_min(values as dynamic) as dynamic
    if values = invalid then return invalid
    if values.count() = 0 then return 2147483647 'infinity

    maxVal = values[0]
    if maxVal = invalid then return invalid
    for i = 1 to values.count() - 1
        if values[i] = invalid then return invalid
        if values[i] < maxVal then maxVal = values[i]
    end for
    return maxVal
end function

function hs_Math_pow(value as dynamic, p = invalid as dynamic) as dynamic
    if value = invalid or p = invalid then return invalid
    return value ^ p
end function

function hs_Math_round(value as dynamic) as dynamic
    if value = invalid then return invalid
    return Int(value + 0.5)
end function

function hs_Math_ceil(value as dynamic) as dynamic
    if value = invalid then return invalid
    return -Int(-value)
end function

function hs_Math_floor(value as dynamic) as dynamic
    if value = invalid then return invalid
    return Int(value)
end function

' Logarithm base 10
function hs_Math_log10(value as dynamic) as dynamic
    if value = invalid or value <= 0 then return 0
    return Log(value) / Log(10)
end function

' Arcsine, returns angle in radians
function hs_Math_asin(value as dynamic) as dynamic
    if value = invalid then return 0
    return Atn(value / Sqr(1 - value * value))
end function

' Arccosine, returns angle in radians
function hs_Math_acos(value as dynamic) as dynamic
    if value = invalid then return 0
    return Atn(Sqr(1 - value * value) / value)
end function

' Arctangent of two values, returns angle in radians
function hs_Math_atan2(y as dynamic, x as dynamic) as dynamic
    if y = invalid or x = invalid then return 0
    if x > 0 then
        return Atn(y / x)
    else if x < 0 and y >= 0 then
        return Atn(y / x) + 3.14159
    else if x < 0 and y < 0 then
        return Atn(y / x) - 3.14159
    else if x = 0 and y > 0 then
        return 1.5708 ' pi/2
    else if x = 0 and y < 0 then
        return -1.5708 ' -pi/2
    else
        return 0
    end if
end function

' Cube root
function hs_Math_cbrt(value as dynamic) as dynamic
    if value = invalid then return 0
    if value = 0
        return 0
    else if value > 0
        return hs_Math_Pow(value, 1 / 3)
    else
        return -hs_Math_Pow(Abs(value), 1 / 3)
    end if
end function

' Truncate decimal portion
function hs_Math_trunc(value as dynamic) as dynamic
    if value = invalid then return invalid
    if value >= 0 then
        return Int(value)
    else
        return Int(value) + 1
    end if
end function

' Nearest single precision float
function hs_Math_fround(value as dynamic) as dynamic
    if value = invalid then return invalid
    v = Fix(value * (2 ^ 24)) / (2 ^ 24)
    ? "FROUND IN " value " OUT " v
end function

' 32-bit integer multiplication
function hs_Math_imul(a as dynamic, b as dynamic) as dynamic
    if a = invalid or b = invalid then return 0
    return (a * b) and &hFFFFFFFF
end function

' ES ToUint32. Abs(LongInteger) loses low bits on Roku, and Int saturates
' outside the signed 32-bit range. Mask integers at their original precision.
function hs_toUint32_unsigned_shift(x as dynamic) as dynamic
    n = hs_Number(x)
    if hs_isInteger(n) then return n and 4294967295&
    if n = invalid or hs_isString(n) then return 0

    ' At 2^84 every representable Double is a multiple of 2^32.
    if n <> n or n >= 19342813113834066795298816# or n <= -19342813113834066795298816# then return 0
    ' Reduce values outside the LongInteger range before truncating toward zero.
    if n >= 9223372036854775808# or n <= -9223372036854775808#
        cycles& = n / 4294967296#
        n = n - cycles& * 4294967296#
    end if
    whole& = n
    return whole& and 4294967295&
end function

' Use signed 32-bit operands for native bitwise operations. Promote results
' to Double afterwards so ordinary JavaScript arithmetic does not overflow.
function hs_toInt32(x as dynamic) as dynamic
    t = type(x)
    if t = "Integer" then return x
    if t = "Double" and x >= -2147483648# and x <= 2147483647#
        signed% = x
        return signed%
    end if
    u = hs_toUint32_unsigned_shift(x)
    if u >= 2147483648& then u = u - 4294967296&
    signed% = u
    return signed%
end function

function hs_bitwise_and(left as dynamic, right as dynamic) as dynamic
    return (hs_toInt32(left) and hs_toInt32(right)) + 0#
end function

function hs_bitwise_or(left as dynamic, right as dynamic) as dynamic
    return (hs_toInt32(left) or hs_toInt32(right)) + 0#
end function

function hs_bitwise_xor(left as dynamic, right as dynamic) as dynamic
    l = hs_toInt32(left)
    r = hs_toInt32(right)
    return ((l or r) and not (l and r)) + 0#
end function

function hs_bitwise_not(value as dynamic) as dynamic
    return (not hs_toInt32(value)) + 0#
end function

' Shift only the low 32 bits, using the low five bits of the shift count.
function hs_left_shift(left as dynamic, right as dynamic) as dynamic
    if type(left) <> "Integer" then left = hs_toInt32(left)
    if type(right) <> "Integer" then right = hs_toInt32(right)
    return (left << (right and 31)) + 0#
end function

' BrightScript >> zero-fills. Shift the complement of a negative operand
' and invert the result to fill with ones without rounding through Float.
function hs_right_shift(left as dynamic, right as dynamic) as dynamic
    if type(left) <> "Integer" then left = hs_toInt32(left)
    if type(right) <> "Integer" then right = hs_toInt32(right)
    bits = right and 31
    if left < 0 then return (not ((not left) >> bits)) + 0#
    return (left >> bits) + 0#
end function

function hs_unsigned_right_shift(left as dynamic, right as dynamic) as dynamic
    value = hs_toUint32_unsigned_shift(left)
    bits = hs_toInt32(right) and 31
    if bits = 0 then return value + 0#
    ' Keep the divisor exact through bit 31 and truncate without Int's Float rounding.
    quotient& = (value + 0#) / (2& ^ bits)
    return quotient& + 0#
end function

' Euclidean distance (sqrt of sum of squares); variadic
function hs_Math_hypot(values as dynamic) as dynamic
    if values = invalid then return 0
    if values.count() = 0 then return 0
    sumSq = 0
    for i = 0 to values.count() - 1
        if values[i] = invalid then return 0
        sumSq = sumSq + values[i] * values[i]
    end for
    return Sqr(sumSq)
end function

' Logarithm base 2
function hs_Math_log2(value as dynamic) as dynamic
    if value = invalid or value <= 0 then return 0
    return Log(value) / Log(2)
end function

' exp(x) - 1, more accurate for small x
function hs_Math_expm1(value as dynamic) as dynamic
    if value = invalid then return 0
    return Exp(value) - 1
end function

' ln(1 + x), more accurate for small x
function hs_Math_log1p(value as dynamic) as dynamic
    if value = invalid then return 0
    return Log(1 + value)
end function

' Count leading zero bits in 32-bit unsigned integer
function hs_Math_clz32(value as dynamic) as dynamic
    if value = invalid then return 32
    n = Int(value)
    if n < 0 then n = n + 4294967296
    n = n and &hFFFFFFFF
    if n = 0 then return 32
    for i = 0 to 31
        bitPos = 31 - i
        if (n >> bitPos) and 1 then return i
    end for
    return 32
end function

' Hyperbolic sine
function hs_Math_sinh(value as dynamic) as dynamic
    if value = invalid then return 0
    ex = Exp(value)
    emx = Exp(-value)
    return (ex - emx) / 2
end function

' Hyperbolic cosine
function hs_Math_cosh(value as dynamic) as dynamic
    if value = invalid then return 1
    ex = Exp(value)
    emx = Exp(-value)
    return (ex + emx) / 2
end function

' Hyperbolic tangent
function hs_Math_tanh(value as dynamic) as dynamic
    if value = invalid then return 0
    ex = Exp(value)
    emx = Exp(-value)
    return (ex - emx) / (ex + emx)
end function

' Inverse hyperbolic sine
function hs_Math_asinh(value as dynamic) as dynamic
    if value = invalid then return 0
    return Log(value + Sqr(value * value + 1))
end function

' Inverse hyperbolic cosine, domain x >= 1
function hs_Math_acosh(value as dynamic) as dynamic
    if value = invalid or value < 1 then return 0
    return Log(value + Sqr(value * value - 1))
end function

' Inverse hyperbolic tangent, domain |x| < 1
function hs_Math_atanh(value as dynamic) as dynamic
    if value = invalid or value <= -1 or value >= 1 then return 0
    return 0.5 * Log((1 + value) / (1 - value))
end function

'+++++++++++++++++++++++++++++++++++++++++++++++++++++++++++++
'++ hs_Regex Class
'+++++++++++++++++++++++++++++++++++++++++++++++++++++++++++++

function hs_Regex(pattern as dynamic, flags = invalid as dynamic) as dynamic
    if flags = invalid
        flags = "" ' Default to no flags
    end if

    ' Filter out unsupported flags for BrightScript roRegex (u and y are not supported)
    ' But keep them in the flags string for JavaScript compatibility
    supportedFlags = flags
    ' Remove u (unicode) and y (sticky) flags as BrightScript doesn't support them
    supportedFlags = supportedFlags.replace("u", "")
    supportedFlags = supportedFlags.replace("y", "")

    ' Remove JavaScript-style forward slash escaping (\/) since BrightScript roRegex doesn't need it
    ' JavaScript RegExp requires \/ but BrightScript treats / as literal
    roRegexPattern = pattern.replace("\/", "/")

    instance = {
        constructorName: "hs_Regex"
        pattern: pattern
        source: pattern
        flags: flags  ' Keep original flags for JS compatibility
        ' Boolean flag properties (read-only)
        global: flags.instr("g") >= 0
        ignoreCase: flags.instr("i") >= 0
        multiline: flags.instr("m") >= 0
        dotAll: flags.instr("s") >= 0
        unicode: flags.instr("u") >= 0
        sticky: flags.instr("y") >= 0
        ' lastIndex for global regex tracking
        lastIndex: 0
        roRegex: CreateObject("roRegex", roRegexPattern, supportedFlags)
        _cachedText: invalid
        _allMatches: invalid
        _matchIndex: 0
    }
    instance.test = function(text as string) as boolean
        return m.roRegex.IsMatch(text)
    end function

    instance.exec = function(text as string) as dynamic
        ' Global regex: emulate JS exec() with /g by stepping through all matches
        if m.flags.instr("g") >= 0 then
            ' Reset cache if the input string changes
            if m._cachedText <> text then
                m._cachedText = text
                m._allMatches = m.roRegex.MatchAll(text)
                m._matchIndex = 0
                m.lastIndex = 0
            end if

            if m._allMatches = invalid or m._matchIndex >= m._allMatches.Count() then
                m.lastIndex = 0  ' Reset when no more matches
                return invalid  ' JS exec() => null
            end if

            matchArray = m._allMatches[m._matchIndex]
            m._matchIndex = m._matchIndex + 1
            ' Update lastIndex to track position (using match index as approximation)
            m.lastIndex = m._matchIndex

            result = []
            result.Push(matchArray[0])  ' full match at index 0
            for i = 1 to matchArray.Count() - 1
                result.Push(matchArray[i])  ' capture groups
            end for

            return result
        end if

        ' Non-global regex: single exec at start of string (current behavior)
        ' Reset lastIndex for non-global regex (always 0)
        m.lastIndex = 0
        matchResult = m.roRegex.Match(text)
        if matchResult.Count() = 0 then
            return invalid
        end if

        result = []
        result.Push(matchResult[0])  ' full match at index 0
        for i = 1 to matchResult.Count() - 1
            result.Push(matchResult[i])  ' capture groups
        end for
        return result
    end function

    instance.match = function(text as string) as dynamic
        return m.exec(text)
    end function

    instance.matchAll = function(text as string) as dynamic
        allMatches = m.roRegex.MatchAll(text)
        if allMatches.Count() = 0
            return []
        else
            result = []
            for each matchArray in allMatches
                ' subArray = []
                ' for each match in matchArray
                '     subArray.Push(match)
                ' end for
                ' result.Push(subArray)
                'not sure how accurate this is!
                result.Push(matchArray[0])
            end for
            return result
        end if
    end function

    instance.replace = function(text as string, replacement as string) as string
        return m.roRegex.Replace(text, replacement)
    end function

    instance.replaceAll = function(text as string, replacement as string) as string
        return m.roRegex.ReplaceAll(text, replacement)
    end function

    instance.split = function(text as string) as dynamic
        return m.roRegex.Split(text)
    end function

    instance.toString = function() as string
        ' Return format: "/pattern/flags"
        return "/" + m.source + "/" + m.flags
    end function

    return instance
end function

'+++++++++++++++++++++++++++++++++++++++++++++++++++++++++++++
'++ Console
'+++++++++++++++++++++++++++++++++++++++++++++++++++++++++++++

function hs_console_indent_prefix() as string
    d = m.__hs_console_group_depth
    if d = invalid or d <= 0 then return ""
    return hs_string_repeat("  ", d)
end function

function hs_console_trace(args as dynamic)
    if args = invalid or not hs_isArray(args) then return invalid

    ind = hs_console_indent_prefix()
    for each arg in args
        if arg <> invalid and hs_isAACompatible(arg) and arg.message <> invalid and arg.backtrace <> invalid
            if ind <> "" then print ind + "[ERROR] " + hs_toString(arg.message) else print "[ERROR] " arg.message
            stackText = hs_getBacktraceText(arg)
            if stackText <> "" then
                if ind <> "" then print ind + stackText else print stackText
            end if
        else
            if ind <> "" then print ind + hs_toString(arg) else ? arg
        end if
    end for

    ' Always print current call stack
    currentStack = hs_getStackTrace(2)
    if currentStack.count() > 0
        stackText = hs_getStackFromBacktrace(currentStack)
        if stackText <> ""
            if ind <> "" then print ind + "Trace:" else print "Trace:"
            if ind <> "" then print ind + stackText else print stackText
        end if
    end if
end function

function hs_native_log(value as dynamic)
    print hs_toString(value)
end function

function hs_console_print(level as string, args as dynamic)
    if args = invalid or not hs_isArray(args) then return invalid
    lineParts = []
    for each arg in args
        lineParts.push(hs_toString(arg))
    end for
    if lineParts.count() > 0
        ind = hs_console_indent_prefix()
        if ind <> ""
            print ind + level + hs_array_join(lineParts, " ")
        else
            print level hs_array_join(lineParts, " ")
        end if
    end if
end function

function hs_console_error(args as dynamic)
    if args = invalid or not hs_isArray(args) then return invalid

    lineParts = []
    errorStacks = []
    for each arg in args
        if arg <> invalid and hs_isAACompatible(arg) and arg.message <> invalid and arg.backtrace <> invalid
            lineParts.push(hs_toString(arg.message))
            stackText = hs_getBacktraceText(arg)
            if stackText <> "" then errorStacks.push(stackText)
        else
            lineParts.push(hs_toString(arg))
        end if
    end for
    ind = hs_console_indent_prefix()
    if lineParts.count() > 0
        if ind <> ""
            print ind + "[ERROR] " + hs_array_join(lineParts, " ")
        else
            print "[ERROR] " hs_array_join(lineParts, " ")
        end if
    end if
    for each stack in errorStacks
        if ind <> "" then print ind + stack else print stack
    end for
end function

' Remote debug logging: forwards to IOC-registered remoteLog (see hosanna-ui logging.ts initRemoteLogging).
function hs_console_remote(args as dynamic)
    if args = invalid or not hs_isArray(args) then return invalid
    aa = GetGlobalAA()
    if aa = invalid or aa.__hs_container = invalid then return invalid
    remoteLogFn = aa.__hs_container.remoteLog
    if remoteLogFn = invalid or not hs_isFunction(remoteLogFn) then return invalid
    lineParts = []
    for each arg in args
        lineParts.push(hs_toString(arg))
    end for
    if lineParts.count() = 0 then return invalid
    msg = hs_array_join(lineParts, " ")
    hs_closure_call(remoteLogFn, invalid, [msg])
end function

function hs_console_time(label as string, filePath = invalid)
    hs_console_perf_ensure()
    m.__hs_perf_timers[label] = hs_perf_now_ms()
end function

function hs_console_timeEnd(label as string, filePath = invalid)
    hs_console_perf_ensure()
    if m.__hs_perf_timers[label] = invalid
        ? "Warning: No timer started for label: " label
        return invalid
    end if
    elapsed = hs_perf_now_ms() - m.__hs_perf_timers[label]
    ? label ":", elapsed, "ms"
    m.__hs_perf_timers.delete(label)
    if filePath <> invalid
        ? "  at " filePath
    end if
end function

function hs_console_timeLog(label as string, filePath = invalid)
    hs_console_perf_ensure()
    if m.__hs_perf_timers[label] = invalid
        ? "Warning: No timer started for label: " label
        return invalid
    end if
    elapsed = hs_perf_now_ms() - m.__hs_perf_timers[label]
    ? label ":", elapsed, "ms (timeLog)"
    if filePath <> invalid
        ? "  at " filePath
    end if
end function

function hs_console_clear()
    ? "---- console.clear ----"
end function

function hs_console_timeStamp(args as dynamic)
    hs_console_perf_ensure()
    label = ""
    if args <> invalid and hs_isArray(args) and args.count() > 0
        label = hs_toString(args[0])
    end if
    print "[TIMESTAMP] " + label + " @ " + hs_toString(hs_perf_now_ms()) + " ms"
end function

function hs_console_assert(condition as dynamic, args as dynamic)
    if hs_truthy(condition) then return invalid
    rest = args
    if rest = invalid or not hs_isArray(rest) then rest = []
    lineParts = []
    for each arg in rest
        lineParts.push(hs_toString(arg))
    end for
    msg = hs_array_join(lineParts, " ")
    if msg = ""
        ? "[ASSERT] Assertion failed"
    else
        ? "[ASSERT] " msg
    end if
end function

function hs_console_normalize_count_label(label as dynamic) as string
    if label = invalid or label = "" then return "default"
    return hs_toString(label)
end function

function hs_console_count(label as dynamic)
    key = hs_console_normalize_count_label(label)
    n = m.__hs_console_counts[key]
    if n = invalid then n = 0
    n = n + 1
    m.__hs_console_counts[key] = n
    ? key ":" n
end function

function hs_console_countReset(label as dynamic)
    key = hs_console_normalize_count_label(label)
    m.__hs_console_counts.delete(key)
end function

function hs_console_group_header(args as dynamic, collapsed as boolean)
    ga = args
    if ga = invalid or not hs_isArray(ga) then ga = []
    lineParts = []
    for each arg in ga
        lineParts.push(hs_toString(arg))
    end for
    title = hs_array_join(lineParts, " ")
    ind = hs_console_indent_prefix()
    suffix = " (collapsed)"
    if collapsed
        if ind <> ""
            print ind + "▼ " + title + suffix
        else
            print "▼ " + title + suffix
        end if
    else
        if ind <> ""
            print ind + "▼ " + title
        else
            print "▼ " + title
        end if
    end if
    m.__hs_console_group_depth = m.__hs_console_group_depth + 1
end function

function hs_console_group(args as dynamic)
    hs_console_group_header(args, false)
end function

function hs_console_groupCollapsed(args as dynamic)
    hs_console_group_header(args, true)
end function

function hs_console_groupEnd()
    if m.__hs_console_group_depth > 0
        m.__hs_console_group_depth = m.__hs_console_group_depth - 1
    end if
    ind = hs_console_indent_prefix()
    if ind <> "" then print ind + "▲" else print "▲"
end function

'+++++++++++++++++++++++++++++++++++++++++++++++++++++++++++++
'++ Array
'+++++++++++++++++++++++++++++++++++++++++++++++++++++++++++++

function hs_array_isArray(value as dynamic) as boolean
    return hs_isArray(value)
end function

function hs_array_from(value as dynamic, mapFn = invalid as dynamic, thisArg = invalid as dynamic) as dynamic
    if thisArg <> invalid
        throw hs_error("Array.from: thisArg not supported")
    end if

    ' Initialize the result array
    result = []

    ' Check for array-like objects with length property (e.g., { length: 5 })
    if hs_isAACompatible(value) and value.length <> invalid
        lengthVal = hs_Number(value.length)
        ' Fix: Check if lengthVal is a string before comparing to "NaN"
        ' hs_Number returns either a numeric type (Integer/Float) or the string "NaN"
        ' The <> operator requires matching types, so we must check type first
        lengthValIsString = getInterface(lengthVal, "ifString") <> invalid
        if not lengthValIsString or (lengthValIsString and lengthVal <> "NaN")
            lengthInt = Int(lengthVal)
            if lengthInt >= 0
                ' Handle array-like object with numeric length
                if mapFn <> invalid
                    ' Iterate from 0 to length-1, passing [value, index] to callback
                    ' For { length: N } objects, numeric keys don't exist, so value is always invalid
                    try
                        for i = 0 to lengthInt - 1
                            result.push(hs_closure_call(mapFn, thisArg, [invalid, i]))
                        end for
                    catch e
                        hs_closure_recycle_if_owned(mapFn)
                        throw e
                    end try
                    hs_closure_recycle_if_owned(mapFn)
                    return result
                else
                    ' No mapFn: create array with invalid elements (sparse array behavior)
                    for i = 0 to lengthInt - 1
                        result.push(invalid)
                    end for
                    return result
                end if
            end if
        end if
    end if

    ' Convert input to an array-like structure
    if hs_array_isArray(value)
        iterable = value
    else if hs_isString(value)
        iterable = value.split("") ' Split string into an array of characters
    else if hs_isAACompatible(value) and value.constructorName = "hs_Iterator"
        iterable = value.toArray()
    else if hs_isAACompatible(value) and value.constructorName = "hs_Set"
        iterable = value.valuesArray()
    else if hs_isAACompatible(value) and value.constructorName = "hs_Map"
        iterable = value.entriesArray()
    else if hs_isAACompatible(value)
        iterable = value.keys() ' Get keys of the associative array
    else if type(value) = "roList" or type(value) = "roArray"
        iterable = value
    else
        return []
    end if

    ' Process each element with the mapping function if provided
    if mapFn <> invalid ' map functoin will be a closure!
        ' For arrays and other iterables, we need to track the index
        index = 0
        try
            for each item in iterable
                result.push(hs_closure_call(mapFn, thisArg, [item, index]))
                index = index + 1
            end for
        catch e
            hs_closure_recycle_if_owned(mapFn)
            throw e
        end try
        hs_closure_recycle_if_owned(mapFn)
        return result
    else
        return iterable
    end if

end function

function hs_ensure_array(value as dynamic) as dynamic
    if hs_array_isArray(value)
        return value
    else if hs_isString(value)
        return value.split("")
    else if hs_isAACompatible(value) and value.constructorName = "hs_Iterator"
        return value.toArray()
    else if hs_isAACompatible(value)
        return value.keys()
    else
        return [value]
    end if
end function

function hs_ensure_aa(value as dynamic) as dynamic
    if hs_isAACompatible(value)
        return value
    else
        return {}
    end if
end function

'+++++++++++++++++++++++++++++++++++++++++++++++++++++++++++++
'++ Application level
'+++++++++++++++++++++++++++++++++++++++++++++++++++++++++++++

function hs_core_ioc_inject(key as dynamic)
    ' ? " CALLING INJECT " key
    instance = m.__hs_container[key]
    if instance = invalid
        ' Try to get it from the ioc container
        instance = m.__hs_ioc.resolve(key)
        if instance <> invalid
            return instance
        end if
        throw hs_error("Service '" + hs_toString(key) + "' not found in the IOC container when injecting into class '" + hs_toString(m.constructorName) + "' " + chr(10) + "Are you relying on a cyclitic dependency - Cyclical dependencies are supported?" + chr(10) + "Did you forget to register it?" + chr(10) + "Is this dendency registered later in your Initializer (see your AppInitializer.ts files)?" + chr(10) + "In this version of hosanna-ui, @inject is performed at class constructor time, so the order of registration is important." + chr(10))
    end if
    return instance
end function

function hs_core_ioc_injectFlag(key as dynamic)
    ' ? " CALLING INJECT FLAGS " key
    return m.__hs_container["developerUtils"]?.getFlag?(key)
end function

function hs_core_ioc_injectBuildConfig(key as dynamic)
    ' ? " CALLING INJECT BUILD CONFIG " key
    return m.__hs_container["buildConfig"]?.getConfig?(key)
end function

function hs_core_ioc_injectObservable(obj as dynamic, field as dynamic, fields as dynamic)
    ' Register the observable field
    value = m.__hs_container[field]
    if value = invalid
        value = m.__hs_ioc.resolve(field)
        if value = invalid
            throw hs_error("Observable '" + hs_toString(field) + "' not found in the IOC container, when injecting into class '" + hs_toString(m.constructorName) + "' " + chr(10) + "Are you relying on a cyclitic dependency - Cyclical dependencies are supported?" + chr(10) + "Did you forget to register it?" + chr(10) + "Is this dendency registered later in your Initializer (see your AppInitializer.ts files)?" + chr(10) + "In this version of hosanna-ui, @inject is performed at class constructor time, so the order of registration is important." + chr(10))
        end if
    end if


    obj.registerObservableField(field, fields)
    obj.updateObservable(field, value)
    return value
end function

function hs_core_setObservable(obj as dynamic, value as dynamic, field as dynamic, fields as dynamic)
    ? " CALLED SET OBSERVABLE " field

    obj.registerObservableField(field, fields)
    obj.updateObservable(field, value)
    return value
end function


function hs_core_ioc_register(key as dynamic, item as dynamic)
    ' ? " REGISTERING " key
    m.__hs_container[key] = item
end function


'+++++++++++++++++++++++++++++++++++++++++++++++++++++++++++++
'++ Observation support
'+++++++++++++++++++++++++++++++++++++++++++++++++++++++++++++

' We need to have a helper that we transpiler observe functions with, because we have to call back to the scope of the function observinng a node field
' The limitation is that we can only observe node fields on an instance of a class
' When we observe a node field, we observe the node, and store a reference in nodeFieldObservers
' This allows us to respond to the node call back and send it forward to the function that is observing the node field
function hs_core_sgnode_observeField(node as dynamic, field as dynamic, callback as dynamic, infoFields = invalid as dynamic, requireScopedEx = false as boolean) as dynamic
    isPort = type(callback) = "roMessagePort"
    if isPort
        if type(node) = "roAssociativeArray"
            scopedExAvailable = type(node.observeFieldScopedEx) = "Function"
        else
            scopedExAvailable = FindMemberFunction(node, "observeFieldScopedEx") <> invalid
        end if
        ' Explicit Ex calls must not silently use the deprecated port semantics.
        if requireScopedEx and not scopedExAvailable
            return false
        end if
        if scopedExAvailable
            if infoFields = invalid
                registrationSucceeded = node.observeFieldScopedEx(field, callback)
            else
                registrationSucceeded = node.observeFieldScopedEx(field, callback, infoFields)
            end if
        else
            ' Preserve the scoped fallback for legacy callers on pre-OS 12 firmware.
            registrationSucceeded = node.observeFieldScoped(field, callback)
        end if
        if registrationSucceeded <> true
            if requireScopedEx then return false
            return "port"
        end if
    end if

    if m.funcId = invalid
        m.funcId = 0
    end if
    m.funcId++

    if node.__oid = invalid
        node.addFields({ "__oid": m.funcId.toStr() })
    end if

    if isPort
        m.__hs_nodeFieldPortObservers[node.__oid + "__" + field] = true
        if requireScopedEx then return registrationSucceeded
        return "port"
    end if

    ' ? "node " node
    ' ? "node " node.__oid
    ' ? "field " field
    ' ? "callback " callback

    info = {
        callback: callback
        node: node
        field: field
        key: node.__oid + "__" + field + "__" + callback._hid
    }

    infosForField = m.__hs_nodeFieldObservers[node.__oid + "__" + field]
    if infosForField = invalid
        infosForField = {}
        m.__hs_nodeFieldObservers[node.__oid + "__" + field] = infosForField
        if m.__hs_main_thread_port <> invalid
            node.observeField(field, m.__hs_main_thread_port)
        else
            node.observeFieldScoped(field, "hs_core_observer_observeFieldCallback")
        end if
    end if
    infosForField[info.key] = info
    return info.key
end function

function hs_core_observer_observeFieldCallback(event as dynamic)
    node = event.getRoSGNode()
    fieldName = event.getField()
    infosForField = m.__hs_nodeFieldObservers[node.__oid + "__" + fieldName]
    if infosForField = invalid
        return invalid
    end if

    for each key in infosForField
        info = infosForField[key]
        hs_closure_call(info.callback, invalid, [event])
    end for
end function

' TODO - we do not have an api that supports unobserving with the function name!
' We will need to know the name of the function we are unobserving.
function hs_core_sgnode_unobserveField(node as dynamic, field as dynamic, callback = invalid as dynamic)
    if callback = invalid
        ' Ports have no callback bucket. Always reach native component-scoped cleanup.
        if node.__oid <> invalid
            fieldKey = node.__oid + "__" + field
            if m.__hs_main_thread_port <> invalid and m.__hs_nodeFieldObservers[fieldKey] <> invalid
                node.unobserveField(field)
            end if
            if m.__hs_main_thread_port = invalid or m.__hs_nodeFieldPortObservers[fieldKey] = true
                node.unobserveFieldScoped(field)
            end if
            m.__hs_nodeFieldObservers.delete(fieldKey)
            m.__hs_nodeFieldPortObservers.delete(fieldKey)
        else
            node.unobserveFieldScoped(field)
        end if
        return invalid
    end if

    if node.__oid = invalid
        ? " Trying to unobserve field that has never been observed (no _oid)"
        return invalid
    end if

    fieldKey = node.__oid + "__" + field
    infosForField = m.__hs_nodeFieldObservers[fieldKey]
    if infosForField = invalid
        ? "no observers registerd for field " field " on node " node.__oid
        return invalid
    end if

    key = fieldKey + "__" + callback.id
    info = infosForField[key]
    if info = invalid
        return invalid
    end if

    infosForField.delete(key)
    if infosForField.count() = 0 and m.__hs_nodeFieldPortObservers[fieldKey] <> true
        if m.__hs_main_thread_port <> invalid
            node.unobserveField(field)
        else
            node.unobserveFieldScoped(field)
        end if
        m.__hs_nodeFieldObservers.delete(fieldKey)
    end if
    ' With a port, retain the empty bucket and dispatcher until field-wide cleanup.
end function

'+++++++++++++++++++++++++++++++++++++++++++++++++++++++++++++
'++ Error handling
'+++++++++++++++++++++++++++++++++++++++++++++++++++++++++++++

function __Error_builder() as dynamic
    return {
        constructorName: "Error"
        name: "Error"
        message: ""
        constructor: function(message = "" as dynamic)
            if message = invalid
                m.message = ""
            else
                m.message = hs_toString(message)
            end if
        end function
    }
end function

function hs_Error(message = "" as dynamic)
    instance = __Error_builder()
    instance.constructor(message)
    return instance
end function

' Returns an array of stack frames (each an AA like {function: "...", filename: "...", line_number: N})
' or [] if no backtrace available. Uses throw/catch to capture current call stack.
function hs_getStackTrace(skipFrames = 2 as integer) as object
    err = invalid
    try
        throw ""
    catch e
        err = e
    end try

    if err = invalid or err.backtrace = invalid or not hs_isArray(err.backtrace)
        return []
    end if

    frames = err.backtrace
    frames.reverse()

    if skipFrames > 0 and frames.count() > skipFrames
        frames = hs_array_slice(frames, skipFrames)
    end if
    return frames
end function

' Given a Roku error.backtrace-style array, convert to JS-like stack string.
' Leaves paths as-is (e.g. pkg:/source/main.brs) since we cannot reliably map to source filenames.
function hs_getStackFromBacktrace(backtrace as dynamic) as string
    if backtrace = invalid or not hs_isArray(backtrace)
        return ""
    end if

    lines = []
    for i = backtrace.count() - 1 to 0 step -1
        item = backtrace[i]
        if hs_isAACompatible(item) and item.function <> invalid and item.filename <> invalid and item.line_number <> invalid
            lines.push("    at " + item.function + " (" + item.filename + ":" + item.line_number.toStr().trim() + ")")
        end if
    end for
    return hs_array_join(lines, chr(10))
end function

' Lazy helper: given an error object, return formatted stack string from error.backtrace.
' If error.rethrow_backtrace is present, appends "rethrown from:" and that stack.
' No mutation of the error object.
function hs_getBacktraceText(error as dynamic) as string
    if error = invalid or not hs_isAACompatible(error)
        return ""
    end if
    result = ""
    if error.backtrace <> invalid and hs_isArray(error.backtrace)
        result = hs_getStackFromBacktrace(error.backtrace)
    end if
    if error.rethrow_backtrace <> invalid and hs_isArray(error.rethrow_backtrace)
        rethrowStack = hs_getStackFromBacktrace(error.rethrow_backtrace)
        if rethrowStack <> ""
            if result <> "" then result = result + chr(10)
            result = result + chr(10) + "rethrown from:" + chr(10) + rethrowStack
        end if
    end if
    return result
end function

function hs_delete(obj as dynamic, key as dynamic)
    if type(obj) = "roAssociativeArray"
        obj.delete(key)
    end if
end function

function hs_isPrototypeOf(obj as dynamic, constructorName as dynamic) as boolean
    ' Check if obj is a prototype of an object with the given constructorName
    if obj = invalid or constructorName = invalid then return false

    ' Ensure obj is an AA-compatible object with a constructorName
    if not hs_isAACompatible(obj) or obj.constructorName = invalid then return false

    ' Use hs_isInstanceOf to check if constructorName is in obj's prototype chain
    return hs_isInstanceOf(obj, constructorName)
end function

function hs_isInstanceOf(obj as dynamic, objType as dynamic) as boolean
    'Is this a class instnace, and of the same type?
    ' ? "A"
    if obj = invalid return false
    ' ? "b"
    if not hs_isAACompatible(obj)
        'check for built-in types
        jsType = m.__hs_typeMap[type(obj)]
        if lcase(jsType) = lcase(objType)
            return true
        end if
        return false
    end if

    if obj.constructorName = invalid return false
    ' ? "C"
    if obj.constructorName = objType return true
    ' ? "D"

    ' nope - need to look up the class hierarchy
    if m.__hs_class_registry = invalid return false
    ' ? "E"
    classHierarchy = m.__hs_class_registry[obj.constructorName]
    ' ? "F " objType " " obj.constructorName
    ' ? classHierarchy
    ' ? formatJson(m.__hs_class_registry, 512)
    if classHierarchy = invalid return false
    ' ? "G " objType

    if classHierarchy[objType] = true
        return true
    end if
    return false
end function

function hs_getClassByName(className as string) as dynamic
    ' Get a class constructor function by class name using reflection data
    ' Supports both simple class names and "path,ClassName" format for disambiguation
    if not hs_isString(className)
        throw hs_error("TypeError: Class name must be a string")
    end if

    ' Check if reflection data is available
    if m.__hs_class_constructors = invalid
        return invalid
    end if

    ' Check if className contains a comma (format: "path,ClassName")
    ' Note: instr() returns 0 when not found, >= 1 when found (1-based index)
    commaIndex = className.instr(",")
    if commaIndex > 0
        ' Parse path and className from "path,ClassName" format
        ' Note: left(n) returns first n characters, so we need commaIndex - 1 to exclude the comma
        filePath = className.left(commaIndex - 1).trim()
        actualClassName = className.mid(commaIndex + 1).trim()

        if filePath = "" or actualClassName = ""
            throw hs_error("TypeError: Both file path and class name are required")
        end if

        ' Use the file path as-is (path aliases are no longer supported in reflection data)
        resolvedPath = filePath

        ' Normalize the path: remove extension, use forward slashes
        ' Remove .ts or .brs extension if present
        if resolvedPath.right(3) = ".ts" or resolvedPath.right(4) = ".brs"
            if resolvedPath.right(3) = ".ts"
                resolvedPath = resolvedPath.left(resolvedPath.len() - 3)
            else
                resolvedPath = resolvedPath.left(resolvedPath.len() - 4)
            end if
        end if

        ' Normalize path separators to forward slashes (replace all backslashes)
        ' Note: instr() returns 0 when not found, >= 1 when found (1-based index)
        normalizedPath = resolvedPath
        while normalizedPath.instr("\\") > 0
            normalizedPath = normalizedPath.replace("\\", "/")
        end while

        ' Look up the constructor entry for this class name
        constructorEntry = m.__hs_class_constructors[actualClassName]
        if constructorEntry = invalid
            return invalid
        end if

        ' If it's an object (duplicate classes), look up by path
        if type(constructorEntry) = "roAssociativeArray"
            constructorPath = constructorEntry[normalizedPath]
            if constructorPath = invalid
                return invalid
            end if
        else
            ' Single class, but path was specified - for unique classes, ignore path and use the class
            ' (path specification is only needed for disambiguation of duplicates)
            constructorPath = constructorEntry
        end if
    else
        ' Simple class name lookup
        constructorEntry = m.__hs_class_constructors[className]
        if constructorEntry = invalid
            return invalid
        end if

        ' Check if this is a duplicate (object) or unique (string)
        if type(constructorEntry) = "roAssociativeArray"
            ' Multiple classes with same name - get first one and warn
            ' Get first key-value pair
            firstPath = invalid
            constructorPath = invalid
            for each pathKey in constructorEntry
                if firstPath = invalid
                    firstPath = pathKey
                    constructorPath = constructorEntry[pathKey]
                end if
            end for

            if constructorPath <> invalid
                ' Build warning message with all available paths
                pathList = ""
                for each pathKey in constructorEntry
                    if pathList <> ""
                        pathList = pathList + "', '"
                    end if
                    pathList = pathList + pathKey + "," + className
                end for
                ? "Found multiple classes for className " className ", returning first. If you want to specify the exact path, use '" pathList "'"
            end if
        else
            ' Unique class name - use directly
            constructorPath = constructorEntry
        end if
    end if

    if constructorPath = invalid
        return invalid
    end if

    ' Split the path to get module name and class name
    parts = constructorPath.split(".")
    if parts.count() < 2
        return invalid
    end if

    moduleName = parts[0]
    actualClassName = parts[1]

    module = hs_getModuleByName(moduleName)
    ' If still not found, the module hasn't been initialized yet
    ' Note: Modules need to be imported/accessed first before hs_getClassByName can find them
    if module = invalid
        return invalid
    end if

    ' Get the class constructor from the module
    classConstructor = module[actualClassName]
    return classConstructor
end function


function hs_getStaticMemberByClassName(className as string, memberName as string) as dynamic
    ' Look up the class in reflection data to get module info
    constructorEntry = m.__hs_class_constructors[className]
    if constructorEntry = invalid
        return invalid
    end if

    ' Handle duplicate classes (use first match)
    if type(constructorEntry) = "roAssociativeArray"
        for each pathKey in constructorEntry
            constructorPath = constructorEntry[pathKey]
            exit for
        end for
    else
        constructorPath = constructorEntry
    end if

    ' Split "moduleName.className" to get module
    parts = constructorPath.split(".")
    moduleName = parts[0]

    module = hs_getModuleByName(moduleName)
    if module = invalid
        return invalid
    end if

    return module.__hs_getStaticMember(className, memberName)
end function


function hs_prompt(text as dynamic, defaultValue as dynamic) as dynamic
    ? "not implemented to show prompt for " text " with default value " defaultValue
    return invalid
end function

'+++++++++++++++++++++++++++++++++++++++++++++++++++++++++++++
'++ Time
'+++++++++++++++++++++++++++++++++++++++++++++++++++++++++++++

function hs_clearInterval(id as dynamic)
    if id <> invalid
        m.__hs_container.timerService.clearInterval(id)
    end if
end function

function hs_clearTimeout(id as dynamic)
    if id <> invalid
        m.__hs_container.timerService.clearTimeout(id)
    end if
end function

function hs_setInterval(callback as dynamic, interval = 0 as dynamic) as dynamic
    return m.__hs_container.timerService.setInterval(callback, interval)
end function

function hs_setTimeout(callback as dynamic, delay = 0 as dynamic) as dynamic
    return m.__hs_container.timerService.setTimeout(callback, delay)
end function

'+++++++++++++++++++++++++++++++++++++++++++++++++++++++++++++
'++ Global Utils
'+++++++++++++++++++++++++++++++++++++++++++++++++++++++++++++

function hs_GetRandomUUID() as string
    return m.__hs_deviceInfo.GetRandomUUID()
end function

function hs_logical_or_bool(left, right)
    left = hs_truthy(left)
    if left <> false then
        return left
    else
        return hs_truthy(right)
    end if
end function


function hs_logical_and_bool(left, right)
    left = hs_truthy(left)
    if left <> false then
        return right ' If left is truthy, return right as truthy
    else
        return hs_truthy(left) ' Otherwise, return left
    end if
end function

'+++++++++++++++++++++++++++++++++++++++++++++++++++++++++++++
'++ Equality
'+++++++++++++++++++++++++++++++++++++++++++++++++++++++++++++

function hs_getNextId() as string
    'TODO - remove this check when unit tests are updated to call init
    if m.__hs_nextId = invalid
        m.__hs_nextId = 0
    end if
    m.__hs_nextId++
    return m.__hs_nextId.toStr()
end function

function hs_equalBooleanLiteral(value as dynamic, expected as boolean) as boolean
    valueType = type(value)
    if valueType = "roBoolean" or valueType = "Boolean" then return value = expected
    return false
end function

function hs_equalOptionalString(left as dynamic, right as dynamic) as boolean
    leftType = type(left)
    rightType = type(right)
    if (leftType = "roString" or leftType = "String") and (rightType = "roString" or rightType = "String")
        return left = right
    end if
    if leftType = "Invalid" or leftType = "roInvalid"
        return rightType = "Invalid" or rightType = "roInvalid"
    end if
    if rightType = "Invalid" or rightType = "roInvalid" then return false
    return hs_equal(left, right)
end function

'TODO - consider strict reference equality
'BRS does not have reference equality, so we have to do a deep comparison
'But this differs from js does.
'For aa and arrays, in future, roku will give us a comparison function
function hs_equal(value1 as dynamic, value2 as dynamic) as boolean
    v1Type = type(value1)
    v2Type = type(value2)
    ' Compare primitives before the object identity check, including boxed numbers.
    prim1Type = m.__hs_primitiveTypes[v1Type]
    if prim1Type <> invalid
        if v1Type = v2Type or prim1Type = m.__hs_primitiveTypes[v2Type]
            return value1 = value2
        end if
        return false
    end if

    if m.__hs_roUtils.IsSameObject(value1, value2)
        return true
    end if

    if v1Type <> v2Type
        ' ? " Different types for equality check: " v1Type " " v2Type
        'different types
        return false
    end if

    if v1Type = "roAssociativeArray"
        if value1._hid <> invalid and value2._hid <> invalid
            'different instances
            return value1._hid = value2._hid
        else
            'we have to do a deep comparison
            'Avoid .count()/.keys() on arbitrary AAs because keys named "count" or "keys" shadow AA methods in BrightScript.
            v1Count = 0
            for each key in value1
                v1Count = v1Count + 1
            end for
            v2Count = 0
            for each key in value2
                v2Count = v2Count + 1
            end for
            if v1Count <> v2Count
                return false
            end if
            for each key in value1
                if not hs_equal(value1[key], value2[key])
                    return false
                end if
                if value1[key] = invalid
                    foundKey = false
                    for each otherKey in value2
                        if otherKey = key
                            foundKey = true
                            exit for
                        end if
                    end for
                    if not foundKey
                        return false
                    end if
                end if
            end for
            return true
        end if
    else if v1Type = "roArray" or v1Type = "roList"
        if value1.count() <> value2.count()
            return false
        end if
        for i = 0 to value1.count() - 1
            if not hs_equal(value1[i], value2[i])
                return false
            end if
        end for
        return true
        ' Special object cases
    else if v1Type = "roByteArray"
        return value1.toHexString() = value2.toHexString()
    else if v1Type = "roDateTime"
        return value1.asSeconds() = value2.asSeconds()
    else if v1Type = "roSGNode"
        return value1.isSameNode(value2)
    else
        ? "Unknown type for equality check: " v1Type
        return true
    end if
end function

' JavaScript strict equality (===) with reference identity for objects and arrays.
' Emitted when transpileOptions.strictObjectEquality is enabled; hs_equal remains
' available for explicit structural value comparisons.
function hs_strict_equal(value1 as dynamic, value2 as dynamic) as boolean
    v1Type = type(value1)
    v2Type = type(value2)

    prim1Type = m.__hs_primitiveTypes[v1Type]
    prim2Type = m.__hs_primitiveTypes[v2Type]
    if prim1Type <> invalid or prim2Type <> invalid
        if prim1Type = prim2Type
            return value1 = value2
        end if
        return false
    end if

    if (v1Type = "Function" or v1Type = "roFunction") and (v2Type = "Function" or v2Type = "roFunction")
        return value1 = value2
    end if

    if v1Type <> v2Type
        return false
    end if

    if v1Type = "roSGNode"
        return value1.isSameNode(value2)
    end if

    if m.__hs_roUtils <> invalid and m.__hs_roUtils.IsSameObject(value1, value2)
        return true
    end if

    return false
end function

'+++++++++++++++++++++++++++++++++++++++++++++++++++++++++++++
'++ TERNARY
'+++++++++++++++++++++++++++++++++++++++++++++++++++++++++++++


function hs_ternary(condition, consequent, alternate)

    ' if condition then
    'TODO - this is SLOW - this should be resolved at the transpiler level
    if hs_truthy(condition) then
        return consequent
    else
        return alternate
    end if
end function


'TODO fix when roku resolve the limit on how many aa elements can be defined in a conditional expressoin
'Usage -
'The elements should be a list of hs_ternaryElement calls, chained by OR
'The key is ht ename of the field to use (must be unique)
'tester must be a call to hs_initialie_ternary with the key and the test
' function hs_ternary(key as string, elements as boolean) as dynamic

'     result = m[key]
'     ' ? " DELETING KEYS"
'     m.delete(key)
'     return result
' end function

' function hs_ternaryElement(valueKey as string, value as dynamic) as boolean
'     m[valueKey] = value
'     ' ? " GETTING ELEMENT " valueKey
'     return true
' end function

'+++++++++++++++++++++++++++++++++++++++++++++++++++++++++++++
'++ Logical OR
'+++++++++++++++++++++++++++++++++++++++++++++++++++++++++++++

function hs_or_zero(value as dynamic) as dynamic
    if hs_truthy(value) then return value
    return 0
end function

function hs_logical_chain(key as string, result as boolean) as dynamic
    if result then
        ' Chain evaluated to true, return stored _true value
        final = m[key + "_true"]
    else
        ' Chain evaluated to false, return stored _false value
        final = m[key + "_false"]
    end if

    ' Cleanup
    m.delete(key + "_true")
    m.delete(key + "_false")

    return final
end function

'Usage: If a value is truthy, store it in a map and return true. If not, return false.
'e.g.  result3 = hs_logical_or_chain("tmpVar3", hs_logical_truth("tmpVar3", "") or hs_logical_truth("tmpVar3", 0) or hs_logical_truth("tmpVar3", invalid))
' Logical AND value function
function hs_logical_value_and(key as string, value as dynamic) as boolean
    ' print "Checking AND value for", key, ":", value
    if not hs_truthy(value) then
        ' print " - Falsy. Storing in", key + "_false", ":", value
        m[key + "_false"] = value ' store first falsy value
        return false ' short-circuit!
    else
        ' print " - Truthy, continuing. Storing last truthy in", key + "_true", ":", value
        m[key + "_true"] = value ' store last truthy (for when all are true)
        return true ' continue evaluation
    end if
end function

' Logical OR value function
function hs_logical_value_or(key as string, value as dynamic) as boolean
    ' print "Checking OR value for", key, ":", value
    if hs_truthy(value) then
        ' print " - Truthy. Storing in", key + "_true", ":", value
        m[key + "_true"] = value ' store first truthy value
        return true ' short-circuit!
    else
        ' print " - Falsy. Storing as fallback in", key + "_false", ":", value
        m[key + "_false"] = value ' store last falsy for fallback
        return false ' continue evaluation
    end if
end function

function hs_truthy(value as dynamic) as boolean
    if value = invalid then return false
    ' int-code lookup measured faster than the string-valued __hs_typeMap on device
    t = m.__hs_primitiveTypes[type(value)]
    if t = 1 then return value <> 0
    if t = 2 then return value <> "" and value <> "NaN"
    if t = 3 then return value
    ' map miss: objects/arrays/nodes/functions are truthy, but an unset local has
    ' type "<uninitialized>" and must remain falsy like invalid
    if type(value) = "<uninitialized>" then return false
    ' (code 4 = invalid is normally handled by the guard above)
    return value <> invalid
end function

' Truthy conversion that preserves invalid for default parameter handling
' When a nullable argument is passed to a boolean parameter with a default value,
' we need to preserve invalid so BrightScript can apply the default value.
function hs_truthy_preserve_invalid(value as dynamic) as dynamic
    if value = invalid then return invalid
    return hs_truthy(value)
end function

'+++++++++++++++++++++++++++++++++++++++++++++++++++++++++++++
'++ Null coalesce
'+++++++++++++++++++++++++++++++++++++++++++++++++++++++++++++
function hs_nullcoalesce(key as string, elements as boolean) as dynamic
    result = m[key]
    m.delete(key)
    return result
end function

function hs_nullcoalesce_element(valueKey as string, testKey as string, value as dynamic) as boolean
    ' print "Checking element for key: "; testKey
    if hs_truthy(value)
        m[valueKey] = value
        return true
    end if
    return false
end function

function hs_wrap(value as dynamic) as dynamic
    return value
end function

'+++++++++++++++++++++++++++++++++++++++++++++++++++++++++++++
'++ Loop helpers
'+++++++++++++++++++++++++++++++++++++++++++++++++++++++++++++

function hs_length(value as dynamic) as dynamic
    if type(value) = "roArray" then return value.count()
    if value = invalid
        return invalid
    end if
    if hs_isString(value)
        return len(value)
    end if
    if hs_isArray(value)
        return value.count()
    end if
    if type(value) = "roByteArray" or getInterface(value, "ifByteArray") <> invalid
        return value.Count()
    end if
    if hs_isAACompatible(value)
        getter = value["get_length"]
        if hs_isFunction(getter)
            return value["get_length"]()
        end if
        reader = value["__hs_read_length"]
        if reader <> invalid
            if hs_isBoolean(reader) then return value.getField("length")
            return value["__hs_read_length"]()
        end if
        return value["length"]
    end if
    return invalid
end function

function hs_loop_length(value as dynamic) as dynamic
    if value = invalid
        return 0
    end if
    vType = m.__hs_typeMap[type(value)]
    if vType = "string"
        return value.len()
    else if vType = "object"
        return value.count()
    end if
    return 0
end function

function hs_structuredClone(obj as dynamic) as dynamic
    clone = invalid
    try
        clone = parseJSON(formatJSON(obj))
    catch error
        ? "[hs_structuredClone] Error cloning object: " + error.message
    end try
    return clone
end function

function hs_getModuleByName(name as string) as dynamic
    module = invalid
    if m.__hs_m <> invalid
        module = m.__hs_m[name]
    end if
    if module = invalid and m.__hs_modules <> invalid
        ' Try looking up by the exact name first
        moduleRef = m.__hs_modules[name]
        if moduleRef = invalid
            ' If not found, try extracting base name (remove _N suffix if present)
            ' Module names are like "ModuleName_1" or "my_utility_1", base names are like "ModuleName" or "my_utility"
            ' Find the last underscore (to handle file names with underscores)
            underscoreIndex = -1
            for i = name.len() - 1 to 0 step -1
                if name.mid(i, 1) = "_"
                    underscoreIndex = i
                    exit for
                end if
            end for
            if underscoreIndex >= 0
                baseName = name.left(underscoreIndex)
                moduleRef = m.__hs_modules[baseName]
            end if
        end if
        if moduleRef <> invalid
            ' If moduleRef is a function pointer, call it to get the module object
            if hs_isFunction(moduleRef)
                module = moduleRef()
            else
                module = moduleRef
            end if
        end if
    end if
    return module
end function
