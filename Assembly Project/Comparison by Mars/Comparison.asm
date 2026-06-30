.data
name: .asciiz "Adham Ashraf Saeed"     # store full name string

newline: .asciiz "\n"                # newline character
colon: .asciiz " : "                 # colon separator string

msgn1: .asciiz "Enter the first number: "   # message for first number
msgn2: .asciiz "Enter the second number: "  # message for second number

greater: .asciiz " > "   # greater than 
equal: .asciiz " = "     # equal 
less: .asciiz " < "      # less than 

#-----------------------------------------------
.text

li $v0,4              # syscall for print string
la $a0,name           # load name address
syscall               # print name

li $v0,4              # syscall for print string
la $a0,newline        # load newline
syscall               # print newline after name

#-----------------------------------------------
li $v0,4              # syscall for print string
la $a0,msgn1          # load message for first number
syscall               # show message

li $v0,5              # syscall for read integer
syscall               # read input
move $t0,$v0          # store first number in $t0

#-----------------------------------------------
li $v0,4              # syscall for print string
la $a0,msgn2          # load message for second number
syscall               # show message

li $v0,5              # syscall for read integer
syscall               # read input
move $t1,$v0          # store second number in $t1

#-----------------------------------------------
bgt $t0,$t1,greaterthan   # if n1 > n2 
blt $t0,$t1,lessthan      # if n1 < n2 
j equalcase               # if n1 = n2

#-----------------------------------------------
equalcase:

li $v0,1              # syscall for print integer
move $a0,$t0          # load first number
syscall               # print first number

li $v0,4              # syscall for print string
la $a0,equal          # load "=" 
syscall               # print equal sign

li $v0,1              # syscall for print integer
move $a0,$t1          # load second number
syscall               # print second number

li $v0,4              # syscall for print string
la $a0,newline        # print newline 
syscall               # output newline

j printchars          # jump to characters 

#-----------------------------------------------
greaterthan:

li $v0,1              # syscall for print integer
move $a0,$t0          # print first number
syscall               # output number

li $v0,4              # syscall for print string
la $a0,greater        # load ">" 
syscall               # print symbol

li $v0,1              # syscall for print integer
move $a0,$t1          # print second number
syscall               # output number

li $v0,4              # syscall for print string
la $a0,newline        # print newline 
syscall               # output newline

j printchars          # jump to characters 

#-----------------------------------------------
lessthan:

li $v0,1              # syscall for print integer
move $a0,$t0          # print first number
syscall               # output number

li $v0,4              # syscall for print string
la $a0,less           # load "<" 
syscall               # print symbol

li $v0,1              # syscall for print integer
move $a0,$t1          # print second number
syscall               # output number

li $v0,4              # syscall for print string
la $a0,newline        # print newline 
syscall               # output newline

#-----------------------------------------------
printchars:


la $t0,name           # load address of name
lb $t2,0($t0)         # load first character

li $v0,11             # syscall for print char
move $a0,$t2          # move character
syscall               # print character

li $v0,4              # syscall for print string
la $a0,colon          # load colon 
syscall               # print colon

li $v0,1              # syscall for print integer 
move $a0,$t2          # move ASCII value
syscall               # print ASCII

li $v0,4              # syscall for print string
la $a0,newline        # print newline
syscall               # output newline

#-----------------------------------------------
lb $t3,6($t0)         # load second character

li $v0,11             # syscall for print char
move $a0,$t3          # move character
syscall               # print character

li $v0,4              # syscall for print string
la $a0,colon          # load colon
syscall               # print colon

li $v0,1              # syscall for print integer 
move $a0,$t3          # move ASCII value
syscall               # print ASCII

li $v0,4              # syscall for print string
la $a0,newline        # print newline
syscall               # output newline

#-----------------------------------------------
lb $t4,13($t0)        # load third character

li $v0,11             # syscall for print char
move $a0,$t4          # move character
syscall               # print character

li $v0,4              # syscall for print string
la $a0,colon          # load colon
syscall               # print colon

li $v0,1              # syscall for print integer 
move $a0,$t4          # move ASCII value
syscall               # print ASCII

li $v0,4              # syscall for print string
la $a0,newline        # print newline
syscall               # output newline

#-----------------------------------------------
exit:
li $v0,10             # syscall to exit program
syscall               # terminate execution
