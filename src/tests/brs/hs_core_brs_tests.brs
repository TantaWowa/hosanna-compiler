'+++++++++++++++++++++++++++++++++++++++++++++++++++++++++++++
'++ Put this code in brsfiddle to run quick tests
'+++++++++++++++++++++++++++++++++++++++++++++++++++++++++++++

'+++++++++++++++++++++++++++++++++++++++++++++++++++++++++++++
'++ Ternary
'+++++++++++++++++++++++++++++++++++++++++++++++++++++++++++++



'Test for ternary
' sub Main()
'     m.testValues = {}
'     AUTO_ID_PREFIX = "prefix_"
'     parentId = "parent123"
'     childIndex = 456

'     ? "TEST 1: parentId is truthy ------------------------------"
'     currentId = hs_ternary("tmp1", hs_initialize_ternary("tmp1", hs_boolean(parentId)), hs_ternaryElement("tmp1", "tmp1_true", AUTO_ID_PREFIX + parentId + "-" + StrI(childIndex)) or hs_ternaryElement("tmp1", "tmp1_false", AUTO_ID_PREFIX + StrI(childIndex)))
'     print "Result (should be prefix_parent123-456): "; currentId

'     ? "TEST 2: parentId is falsy ------------------------------"
'     parentId = ""
'     currentId = hs_ternary("tmp2", hs_initialize_ternary("tmp2", hs_boolean(parentId)), hs_ternaryElement("tmp2", "tmp2_true", AUTO_ID_PREFIX + parentId + "-" + StrI(childIndex)) or hs_ternaryElement("tmp2", "tmp2_false", AUTO_ID_PREFIX + StrI(childIndex)))
'     print "Result (should be prefix_456): "; currentId
' end sub

' function hs_ternary(key as string, tester as dynamic, elements as boolean) as dynamic

'     result = m[key]
' 	m.delete(key)
' 	return result
' end function


'+++++++++++++++++++++++++++++++++++++++++++++++++++++++++++++
'++ Logical OR
'+++++++++++++++++++++++++++++++++++++++++++++++++++++++++++++


' sub Main()
'     ' Test cases: mix of truthy, falsy, and optional chaining-like stuff
' 		? " TEST 0------------------------------"
'     result0 = hs_logical_or_chain("tmpVar3", hs_logical_truth("tmpVar3", "SHOULD CALL ONCE ") or hs_logical_truth("tmpVar3", 0) or hs_logical_truth("tmpVar3", invalid))
'     print "Result 3 (should be invalid): "; result3
' 	? " TEST 1------------------------------"
'     result1 = hs_logical_or_chain("tmpVar1", hs_logical_truth("tmpVar1", invalid) or hs_logical_truth("tmpVar1", "") or hs_logical_truth("tmpVar1", "Hello"))
'     print "Result 1 (should be 'Hello'): "; result1

' 	? " TEST 2------------------------------"
'     result2 = hs_logical_or_chain("tmpVar2", hs_logical_truth("tmpVar2", 0) or hs_logical_truth("tmpVar2", invalid) or hs_logical_truth("tmpVar2", 42))
'     print "Result 2 (should be 42): "; result2

' 	? " TEST 3------------------------------"
'     result3 = hs_logical_or_chain("tmpVar3", hs_logical_truth("tmpVar3", "") or hs_logical_truth("tmpVar3", 0) or hs_logical_truth("tmpVar3", invalid))
'     print "Result 3 (should be invalid): "; result3
' end sub

' function hs_logical_truth(storageKey as string, value as dynamic) as boolean
'     print "Checking " + storageKey + " with value: "; value
'     if hs_truthy(value) then
'         print " - Truthy! Storing: "; value
'         m[storageKey] = value
'         return true
'     end if
'     print " - Falsy, moving on"
'     return false
' end function

' function hs_logical_or_chain(storageKey as string, result as boolean) as dynamic
'     if result then
'         print "Chain resolved for " + storageKey + ", returning: "; m[storageKey]
'         result = m[storageKey]
' 		m.delete(storageKey)
'     end if
'     print "Chain failed for " + storageKey + ", returning invalid"
'     return invalid
' end function

' function hs_truthy(value as dynamic) as boolean
'     ' BrightScript truthiness: non-empty string, non-zero number, non-invalid
'     if value = invalid then return false
'     if Type(value) = "roString" or Type(value) = "String" then return value <> ""
'     if Type(value) = "roInt" or Type(value) = "roInteger" then return value <> 0
'     return true ' Assume other types are truthy unless invalid
' end function