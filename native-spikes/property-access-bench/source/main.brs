' Compare literal dotted and computed AA member operations on Roku hardware.
' The compiler WIP rewrites interface-typed camelCase writes from the dotted
' form to the computed-string form measured here.

sub Main()
    screen = createObject("roSGScreen")
    port = createObject("roMessagePort")
    screen.setMessagePort(port)
    screen.createScene("BenchScene")
    screen.show()

    m.out = []
    print "BENCH_START"
    runBench()

    ' Buffer and replay results because the Roku debug port allows one client.
    for dump = 1 to 3
        print "DUMP_START," + dump.toStr()
        for each line in m.out
            print line
        end for
        print "DUMP_END," + dump.toStr()
        sleep(3000)
    end for
    print "BENCH_EXIT"
    wait(1000, port)
end sub

sub emit(line as string)
    m.out.push(line)
end sub

function microsPerOp(milliseconds as dynamic, iterations as integer) as float
    return (milliseconds * 1000.0) / iterations
end function

function timeReadBaseline(iterations as integer) as object
    timer = createObject("roTimespan")
    accumulator = 0
    timer.mark()
    for i = 1 to iterations
        accumulator += 17
    end for
    return { milliseconds: timer.totalMilliseconds(), sink: accumulator }
end function

function timeDottedRead(data as object, iterations as integer) as object
    timer = createObject("roTimespan")
    accumulator = 0
    timer.mark()
    for i = 1 to iterations
        accumulator += data.camelCaseValue
    end for
    return { milliseconds: timer.totalMilliseconds(), sink: accumulator }
end function

function timeComputedRead(data as object, iterations as integer) as object
    timer = createObject("roTimespan")
    accumulator = 0
    timer.mark()
    for i = 1 to iterations
        accumulator += data["camelCaseValue"]
    end for
    return { milliseconds: timer.totalMilliseconds(), sink: accumulator }
end function

function timeWriteBaseline(iterations as integer) as object
    timer = createObject("roTimespan")
    sink = 0
    timer.mark()
    for i = 1 to iterations
        sink = i
    end for
    return { milliseconds: timer.totalMilliseconds(), sink: sink }
end function

function timeDottedWrite(data as object, iterations as integer) as object
    timer = createObject("roTimespan")
    timer.mark()
    for i = 1 to iterations
        data.camelCaseValue = i
    end for
    return { milliseconds: timer.totalMilliseconds(), sink: data.camelCaseValue }
end function

function timeComputedWrite(data as object, iterations as integer) as object
    timer = createObject("roTimespan")
    timer.mark()
    for i = 1 to iterations
        data["camelCaseValue"] = i
    end for
    return { milliseconds: timer.totalMilliseconds(), sink: data["camelCaseValue"] }
end function

sub recordSample(operation as string, variant as string, round as integer, result as object, iterations as integer, best as object)
    micros = microsPerOp(result.milliseconds, iterations)
    emit("SAMPLE," + operation + "," + variant + "," + round.toStr() + "," + micros.toStr())
    if micros < best[variant] then best[variant] = micros
    m.lastSink = result.sink
end sub

function keyList(data as object) as string
    result = ""
    for each key in data.keys()
        if result <> "" then result += "|"
        result += key
    end for
    return result
end function

function printable(value as dynamic) as string
    if value = invalid then return "<invalid>"
    return value.toStr()
end function

sub runReadSemantics()
    exactOnly = parseJson("{""camelCaseValue"":17}")
    lowerOnly = parseJson("{""camelcasevalue"":29}")
    collision = parseJson("{""camelCaseValue"":17,""camelcasevalue"":29}")

    emit("READ,exactOnly,dotExact," + printable(exactOnly.camelCaseValue))
    emit("READ,exactOnly,dotWrongCase," + printable(exactOnly.camelcasevalue))
    emit("READ,exactOnly,bracketExact," + printable(exactOnly["camelCaseValue"]))
    emit("READ,exactOnly,bracketWrongCase," + printable(exactOnly["camelcasevalue"]))
    emit("READ,lowerOnly,dotExpectedCase," + printable(lowerOnly.camelCaseValue))
    emit("READ,lowerOnly,bracketExpectedCase," + printable(lowerOnly["camelCaseValue"]))
    emit("READ,collision,keys," + keyList(collision))
    emit("READ,collision,dotExact," + printable(collision.camelCaseValue))
    emit("READ,collision,dotLower," + printable(collision.camelcasevalue))
    emit("READ,collision,bracketExact," + printable(collision["camelCaseValue"]))
    emit("READ,collision,bracketLower," + printable(collision["camelcasevalue"]))
end sub

sub runBench()
    iterations = 2000000
    warmupIterations = 100000
    rounds = 7

    deviceInfo = createObject("roDeviceInfo")
    emit("META,model," + deviceInfo.getModel())
    emit("META,iterations," + iterations.toStr())
    emit("META,rounds," + rounds.toStr())
    emit("META,readShape,parseJsonExistingKey")
    emit("META,writeShape,parseJsonEmpty")
    runReadSemantics()

    dottedReadData = parseJson("{""camelCaseValue"":17}")
    computedReadData = parseJson("{""camelCaseValue"":17}")
    dottedWriteData = parseJson("{}")
    computedWriteData = parseJson("{}")

    ' Warm every path before collecting samples.
    timeReadBaseline(warmupIterations)
    timeDottedRead(dottedReadData, warmupIterations)
    timeComputedRead(computedReadData, warmupIterations)
    timeWriteBaseline(warmupIterations)
    timeDottedWrite(dottedWriteData, warmupIterations)
    timeComputedWrite(computedWriteData, warmupIterations)

    readBest = { baseline: 999999.0, dot: 999999.0, computed: 999999.0 }
    writeBest = { baseline: 999999.0, dot: 999999.0, computed: 999999.0 }

    for round = 1 to rounds
        recordSample("read", "baseline", round, timeReadBaseline(iterations), iterations, readBest)
        if round mod 2 = 1
            recordSample("read", "dot", round, timeDottedRead(dottedReadData, iterations), iterations, readBest)
            recordSample("read", "computed", round, timeComputedRead(computedReadData, iterations), iterations, readBest)
        else
            recordSample("read", "computed", round, timeComputedRead(computedReadData, iterations), iterations, readBest)
            recordSample("read", "dot", round, timeDottedRead(dottedReadData, iterations), iterations, readBest)
        end if

        recordSample("write", "baseline", round, timeWriteBaseline(iterations), iterations, writeBest)
        if round mod 2 = 1
            recordSample("write", "dot", round, timeDottedWrite(dottedWriteData, iterations), iterations, writeBest)
            recordSample("write", "computed", round, timeComputedWrite(computedWriteData, iterations), iterations, writeBest)
        else
            recordSample("write", "computed", round, timeComputedWrite(computedWriteData, iterations), iterations, writeBest)
            recordSample("write", "dot", round, timeDottedWrite(dottedWriteData, iterations), iterations, writeBest)
        end if
    end for

    emit("SUMMARY,read,baseline," + readBest.baseline.toStr() + ",dot," + readBest.dot.toStr() + ",computed," + readBest.computed.toStr() + ",computedOverDot," + (readBest.computed / readBest.dot).toStr())
    emit("SUMMARY,write,baseline," + writeBest.baseline.toStr() + ",dot," + writeBest.dot.toStr() + ",computed," + writeBest.computed.toStr() + ",computedOverDot," + (writeBest.computed / writeBest.dot).toStr())
    emit("KEYS,dotWrite," + keyList(dottedWriteData))
    emit("KEYS,computedWrite," + keyList(computedWriteData))
    emit("CHECKSUM," + m.lastSink.toStr())
    emit("BENCH_DONE")
end sub
