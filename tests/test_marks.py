import io
import zipfile

from server.sheets import legend_cells

NS = 'xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"'


def xlsx(cells: str) -> bytes:
    """A one-tab workbook 'JAC' with fills: 0 none, 1 gray125, 2 turquoise; styles: 0 plain, 1 turquoise."""
    b = io.BytesIO()
    with zipfile.ZipFile(b, "w") as z:
        z.writestr("xl/workbook.xml", f'<workbook {NS} xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">'
                   '<sheets><sheet name="JAC" sheetId="1" r:id="rId1"/></sheets></workbook>')
        z.writestr("xl/_rels/workbook.xml.rels", '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
                   '<Relationship Id="rId1" Target="worksheets/sheet1.xml"/></Relationships>')
        z.writestr("xl/styles.xml", f'<styleSheet {NS}><fills><fill><patternFill patternType="none"/></fill>'
                   '<fill><patternFill patternType="gray125"/></fill>'
                   '<fill><patternFill patternType="solid"><fgColor rgb="FF00FFFF"/></patternFill></fill></fills>'
                   '<cellXfs><xf fillId="0"/><xf fillId="2"/></cellXfs></styleSheet>')
        z.writestr("xl/sharedStrings.xml", f'<sst {NS}><si><t>New Members/Excused</t></si><si><t>Present</t></si></sst>')
        z.writestr("xl/worksheets/sheet1.xml", f'<worksheet {NS}><sheetData>{cells}</sheetData></worksheet>')
    return b.getvalue()


def test_cells_in_the_legend_colour():
    data = xlsx('<row r="34"><c r="R34" s="1"/><c r="S34" s="1"/><c r="T34" t="s"><v>1</v></c></row>'
                '<row r="44"><c r="B44" t="s"><v>0</v></c><c r="C44" s="1"/></row>')
    out = legend_cells(data, "JAC", "New Members/Excused")
    assert out["color"] == "00FFFF" and out["cells"] == [[33, 17], [33, 18]]  # the swatch C44 left out


def test_no_legend_no_marks():
    out = legend_cells(xlsx('<row r="34"><c r="S34" s="1"/></row>'), "JAC", "New Members/Excused")
    assert out["cells"] == [] and out["color"] is None
    assert legend_cells(xlsx(""), "Other tab", "x")["cells"] == []
