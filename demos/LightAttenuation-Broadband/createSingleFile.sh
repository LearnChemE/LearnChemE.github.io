# Create a single-file version of a simulation for easier distribution and LLM processing. This script will combine all necessary files into one single file.
SIMULATION_NAME=$(basename -- "$PWD" | tr -cd 'a-zA-Z0-9')
OUTPUT_FILE="${SIMULATION_NAME}_single.txt"
echo "Creating single-file version of simulation: $SIMULATION_NAME"

# Identify the main HTML file (assuming it's named index.html)
MAIN_HTML_FILE="index.html"
# Check if the main HTML file exists
if [ ! -f "$MAIN_HTML_FILE" ]; then
    echo "Error: Main HTML file '$MAIN_HTML_FILE' not found in the current directory."
    exit 1
fi

SRC_FILES=(MAIN_HTML_FILE)
# Find all source files (HTML, JS, CSS) in the current directory and subdirectories
while IFS= read -r -d '' file; do
    SRC_FILES+=("$file")
done < <(find . -type f \( -name "*.html" -o -name "*.js" -o -name "*.css" \) -print0)
# Remove this script itself from the list of source files
SRC_FILES=("${SRC_FILES[@]/$0}")

# cat the contents of each file into the output file, starting with the main HTML file
echo "Combining files into $OUTPUT_FILE..."
> "$OUTPUT_FILE"  # Clear the output file if it exists
for file in "${SRC_FILES[@]}"; do
    echo "Adding $file to $OUTPUT_FILE"
    echo -e "\n\n/* Contents of $file */\n" >> "$OUTPUT_FILE"
    cat "$file" >> "$OUTPUT_FILE"
done

echo "Single-file version created: $OUTPUT_FILE"