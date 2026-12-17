import fs from 'fs';
import clipboardy from 'clipboardy';

async function convertClipboardToNotebook(outputFile) {
  // Get the text from the clipboard
  const markdown = await clipboardy.read();

  // Split the markdown content by code blocks and non-code blocks
  const codeBlockRegex = /```(.*?)\n([\s\S]*?)```/g;
  const notebookCells = [];

  let lastIndex = 0;
  let match;


  // Loop through code blocks
  while ((match = codeBlockRegex.exec(markdown)) !== null) {
      // eslint-disable-next-line @typescript-eslint/no-unused-vars
    const [fullMatch, lang, code] = match;

    // Add non-code text as markdown cells
    if (match.index > lastIndex) {
      const markdownContent = markdown.slice(lastIndex, match.index).trim();
      if (markdownContent) {
        notebookCells.push({
          cell_type: 'markdown',
          metadata: {},
          source: [markdownContent + '\n']
        });
      }
    }

    // Add code block as a code cell (typescript by default)
    notebookCells.push({
      cell_type: 'code',
      execution_count: null,
      metadata: {},
      outputs: [],
      source: [code.trim() + '\n']
    });

    lastIndex = match.index + fullMatch.length;
  }

  // Add any remaining markdown after the last code block
  if (lastIndex < markdown.length) {
    const remainingMarkdown = markdown.slice(lastIndex).trim();
    if (remainingMarkdown) {
      notebookCells.push({
        cell_type: 'markdown',
        metadata: {},
        source: [remainingMarkdown + '\n']
      });
    }
  }

  // Jupyter notebook structure
  const notebook = {
    cells: notebookCells,
    metadata: {
      kernelspec: {
        display_name: "TypeScript",
        language: "typescript",
        name: "typescript"
      },
      language_info: {
        name: "typescript"
      }
    },
    nbformat: 4,
    nbformat_minor: 5
  };

  // Write the notebook to a .ipynb file
  fs.writeFileSync(outputFile, JSON.stringify(notebook, null, 2), 'utf-8');
    // eslint-disable-next-line no-undef
  console.log(`Converted clipboard content to ${outputFile}`);
}

// Replace 'output.ipynb' with your desired notebook output file
convertClipboardToNotebook('output.ipynb');
