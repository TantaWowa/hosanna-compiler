const fs = require('fs');
const path = require('path');

// Function to generate a random integer between min and max (inclusive)
const getRandomInt = (min, max) => Math.floor(Math.random() * (max - min + 1)) + min;

// Function to generate random BrightScript code with a line count between minLines and maxLines
const generateRandomBrightScript = (minLines, maxLines) => {
    const lineOptions = [
        'print "Hello World!"',
        `arr = []`,
        'if true then\n    print "Condition met"\nend if',
        'for i = 0 to 10\n    print i\nend for',
        'while true\n    exit while\nend while',
        'x = 5',
        'y = 10',
        'z = x + y',
    ];

    const lines = getRandomInt(minLines, maxLines);
    let code = '';

    for (let i = 0; i < lines; i++) {
        code += lineOptions[getRandomInt(0, lineOptions.length - 1)] + '\n';
    }

    return code;
};

// Function to generate a unique function name
const generateFunctionName = (fileIndex, funcIndex) => `myFunction_${fileIndex}_${funcIndex}`;

// Function to create BrightScript file with a specified number of functions
const createBrightScriptFile = (fileIndex, functionsCount, minLines, maxLines, outputDir) => {
    let content = '';

    for (let i = 0; i < functionsCount; i++) {
        const funcName = generateFunctionName(fileIndex, i);
        const code = generateRandomBrightScript(minLines, maxLines);

        content += `function ${funcName}()\n${code}end function\n\n`;
    }

    const filePath = path.join(outputDir, `script_${fileIndex}.brs`);
    fs.writeFileSync(filePath, content);
};

// Function to create the XML file with all script imports
const createXMLFile = (scriptsCount, outputDir) => {
    let content = '<?xml version="1.0" encoding="UTF-8"?>\n<component name="ScriptImportTest" extends="Group">\n';

    for (let i = 0; i < scriptsCount; i++) {
        content += `    <script type="text/brightscript" uri="pkg:/components/generated/script_${i}.brs" />\n`;
    }

    content += '</component>';

    const filePath = path.join(outputDir, 'scripts.xml');
    fs.writeFileSync(filePath, content);
};

// Main function to generate all files
const generateBrightScriptFiles = (scriptsCount, functionsPerScript, minLines, maxLines, outputDir) => {
    // Ensure output directory exists
    if (!fs.existsSync(outputDir)) {
        fs.mkdirSync(outputDir, { recursive: true });
    }

    // Generate each BrightScript file
    for (let i = 0; i < scriptsCount; i++) {
        createBrightScriptFile(i, functionsPerScript, minLines, maxLines, outputDir);
    }

    // Generate the XML file
    createXMLFile(scriptsCount, outputDir);

    console.log(`Generated ${scriptsCount} BrightScript files in ${outputDir}`);
};

// Example usage
const scriptsCount = parseInt(process.argv[2], 10); // Number of script files
const functionsPerScript = parseInt(process.argv[3], 10); // Number of functions per script
const minLines = parseInt(process.argv[4], 10); // Minimum lines per function
const maxLines = parseInt(process.argv[5], 10); // Maximum lines per function
const outputDir = process.argv[6]; // Output folder

// Validate input arguments
if (isNaN(scriptsCount) || isNaN(functionsPerScript) || isNaN(minLines) || isNaN(maxLines) || !outputDir) {
    console.error('Usage: node generate.js <scriptsCount> <functionsPerScript> <minLines> <maxLines> <outputDir>');
    process.exit(1);
}

generateBrightScriptFiles(scriptsCount, functionsPerScript, minLines, maxLines, outputDir);