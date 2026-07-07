import ExcelJS from 'exceljs';
import * as path from 'path';
import * as fs from 'fs';

export interface TabularSheet {
  name: string;
  headers: string[];
  rows: any[][];
  hasFormulas?: boolean;
}

export interface GenerateSheetArgs {
  sheets: TabularSheet[];
  outputFileName: string;
}

export const SHEET_TOOL_DEFINITION = {
  type: 'function',
  function: {
    name: 'generate_sheet',
    description: 'Generate an Excel spreadsheet (.xlsx) from tabular data',
    parameters: {
      type: 'object',
      properties: {
        sheets: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              name: { type: 'string', description: 'Name of the sheet tab (e.g. Q3 Sales)' },
              headers: {
                type: 'array',
                items: { type: 'string' },
                description: 'Column header labels'
              },
              rows: {
                type: 'array',
                items: {
                  type: 'array',
                  items: { type: 'string', description: 'Cell value (can be a string label, number string e.g. "100.5", or formula e.g. "=SUM(A1:A5)")' }
                },
                description: 'Tabular rows of data'
              },
              hasFormulas: { type: 'boolean', description: 'Set true if rows contain formula strings (e.g. =SUM(A1:A5))' }
            },
            required: ['name', 'headers', 'rows']
          }
        },
        outputFileName: { type: 'string', description: 'Target filename (e.g. monthly_budget.xlsx)' }
      },
      required: ['sheets', 'outputFileName']
    }
  }
};

export async function handleGenerateSheet(args: GenerateSheetArgs, outputDir: string): Promise<string> {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'AgentDesk';
  workbook.lastModifiedBy = 'AgentDesk';

  for (const s of args.sheets) {
    const ws = workbook.addWorksheet(s.name, {
      views: [{ showGridLines: true }]
    });

    // Add Headers
    ws.columns = s.headers.map(h => ({
      header: h,
      key: h,
      width: Math.max(h.length + 5, 12)
    }));

    // Style Header Row
    const headerRow = ws.getRow(1);
    headerRow.font = { name: 'Arial', bold: true, color: { argb: 'FFFFFFFF' } };
    headerRow.fill = {
      type: 'pattern',
      pattern: 'solid',
      fgColor: { argb: 'FFE8536A' } // ARIN-OS pink accent for header
    };
    headerRow.alignment = { vertical: 'middle', horizontal: 'left' };

    // Add Rows
    for (const rowData of s.rows) {
      // If there are formula strings, map them to formula objects
      const processedRow = rowData.map(val => {
        if (typeof val === 'string') {
          if (val.startsWith('=')) {
            return { formula: val.slice(1) };
          }
          // Convert numeric values back to numbers for Excel mathematical compatibility
          const num = Number(val);
          if (!isNaN(num) && val.trim() !== '') {
            return num;
          }
        }
        return val;
      });
      ws.addRow(processedRow);
    }

    // Auto-fit Columns based on content length
    ws.columns.forEach(col => {
      let maxLen = 0;
      col.values?.forEach(val => {
        let valStr = '';
        if (val && typeof val === 'object' && 'formula' in val) {
          valStr = '=' + val.formula;
        } else if (val !== undefined && val !== null) {
          valStr = String(val);
        }
        if (valStr.length > maxLen) {
          maxLen = valStr.length;
        }
      });
      col.width = Math.min(Math.max(maxLen + 4, 12), 40); // Cap width between 12 and 40
    });
  }

  const cleanFileName = args.outputFileName.endsWith('.xlsx') ? args.outputFileName : `${args.outputFileName}.xlsx`;
  const targetPath = path.join(outputDir, cleanFileName);
  console.log(`[sheet.tool] [BUILDING] Resolving XLSX file: ${targetPath}`);

  // Ensure outputDir exists
  if (!fs.existsSync(outputDir)) {
    fs.mkdirSync(outputDir, { recursive: true });
  }

  try {
    await workbook.xlsx.writeFile(targetPath);
    console.log(`[sheet.tool] [SUCCESS] Excel workbook created successfully: ${targetPath}`);
    return targetPath;
  } catch (err: any) {
    console.error(`[sheet.tool] [ERROR] Writing Excel workbook failed:`, err.message);
    throw err;
  }
}
