import React, { useEffect, useRef } from 'react';
import * as d3 from 'd3';

const TemperatureCanvas = ({ temperatureData, projection, width, height, tempRange }) => {
  const canvasRef = useRef(null);

  useEffect(() => {
    if (!canvasRef.current || !temperatureData || temperatureData.length === 0) return;

    const canvas = canvasRef.current;
    const ctx = canvas.getContext('2d');

    // Clear canvas
    ctx.clearRect(0, 0, width, height);

    // Create color scale matching NDFD map colors
    const tempToColor = d3.scaleSequential()
      .domain([tempRange.min, tempRange.max])
      .interpolator(d3.interpolateRgbBasis([
        '#9370db', // Very cold - purple
        '#4169e1', // Cold - royal blue
        '#1e90ff', // Cool - dodger blue
        '#00bfff', // Mild cool - deep sky blue
        '#48d1cc', // Cool-moderate - medium turquoise
        '#3cb371', // Moderate-cool - medium sea green
        '#90ee90', // Moderate - light green
        '#ffff00', // Warm - yellow
        '#ffd700', // Warm-hot - gold
        '#ffa500', // Hot - orange
        '#ff8c00', // Very hot - dark orange
        '#ff4500', // Extreme hot - orange red
        '#dc143c', // Very extreme - crimson
        '#8b0000'  // Ultra extreme - dark red
      ]));

    // Project all temperature points to pixel coordinates
    const projectedPoints = temperatureData
      .map(point => {
        const coords = projection([point.lon, point.lat]);
        if (!coords) return null;
        return {
          x: coords[0],
          y: coords[1],
          temp: point.temp
        };
      })
      .filter(p => p !== null);

    if (projectedPoints.length === 0) return;

    // Create a grid for interpolation
    const gridSize = 4; // Pixel size of each grid cell (smaller = higher quality but slower)
    const gridWidth = Math.ceil(width / gridSize);
    const gridHeight = Math.ceil(height / gridSize);

    // Use Inverse Distance Weighting (IDW) for interpolation
    const idwPower = 2; // Higher = more weight to closer points
    const maxDistance = 200; // Maximum distance to search for points

    // Create image data
    const imageData = ctx.createImageData(width, height);
    const data = imageData.data;

    // Process in grid cells for efficiency
    for (let gy = 0; gy < gridHeight; gy++) {
      for (let gx = 0; gx < gridWidth; gx++) {
        const px = gx * gridSize;
        const py = gy * gridSize;

        // Find nearby points using spatial search
        let sumWeights = 0;
        let sumTemp = 0;
        let closestDistance = Infinity;

        for (const point of projectedPoints) {
          const dx = point.x - px;
          const dy = point.y - py;
          const distance = Math.sqrt(dx * dx + dy * dy);

          if (distance < closestDistance) {
            closestDistance = distance;
          }

          // If very close, use exact value
          if (distance < 1) {
            sumTemp = point.temp;
            sumWeights = 1;
            break;
          }

          // Only use points within max distance
          if (distance < maxDistance) {
            const weight = 1 / Math.pow(distance, idwPower);
            sumWeights += weight;
            sumTemp += point.temp * weight;
          }
        }

        // Calculate interpolated temperature
        const interpolatedTemp = sumWeights > 0 ? sumTemp / sumWeights : null;

        if (interpolatedTemp !== null) {
          const color = d3.color(tempToColor(interpolatedTemp));
          const alpha = Math.max(0, Math.min(1, 1 - (closestDistance / maxDistance)));

          // Fill the grid cell
          for (let dy = 0; dy < gridSize && py + dy < height; dy++) {
            for (let dx = 0; dx < gridSize && px + dx < width; dx++) {
              const index = ((py + dy) * width + (px + dx)) * 4;
              data[index] = color.r;
              data[index + 1] = color.g;
              data[index + 2] = color.b;
              data[index + 3] = alpha * 200; // Semi-transparent
            }
          }
        }
      }
    }

    // Apply smoothing for better gradients
    ctx.putImageData(imageData, 0, 0);

    // Apply blur for smoother appearance
    ctx.filter = 'blur(2px)';
    ctx.drawImage(canvas, 0, 0);
    ctx.filter = 'none';

    // Draw contour lines for temperature boundaries
    const contourIntervals = []; // Temperature values to draw contours for
    for (let temp = Math.ceil(tempRange.min / 10) * 10; temp <= tempRange.max; temp += 10) {
      contourIntervals.push(temp);
    }

    // Create a temperature grid for marching squares algorithm
    const contourGridSize = 8; // Sample every N pixels for contour detection
    const contourWidth = Math.ceil(width / contourGridSize);
    const contourHeight = Math.ceil(height / contourGridSize);
    const tempGrid = [];

    // Build temperature grid using IDW interpolation
    for (let gy = 0; gy < contourHeight; gy++) {
      tempGrid[gy] = [];
      for (let gx = 0; gx < contourWidth; gx++) {
        const px = gx * contourGridSize;
        const py = gy * contourGridSize;

        let sumWeights = 0;
        let sumTemp = 0;

        for (const point of projectedPoints) {
          const dx = point.x - px;
          const dy = point.y - py;
          const distance = Math.sqrt(dx * dx + dy * dy);

          if (distance < 1) {
            sumTemp = point.temp;
            sumWeights = 1;
            break;
          }

          if (distance < maxDistance) {
            const weight = 1 / Math.pow(distance, idwPower);
            sumWeights += weight;
            sumTemp += point.temp * weight;
          }
        }

        tempGrid[gy][gx] = sumWeights > 0 ? sumTemp / sumWeights : null;
      }
    }

    // Draw contour lines using marching squares
    ctx.strokeStyle = 'rgba(0, 0, 0, 0.6)';
    ctx.lineWidth = 1.5;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    for (const contourTemp of contourIntervals) {
      ctx.beginPath();

      // Marching squares algorithm
      for (let gy = 0; gy < contourHeight - 1; gy++) {
        for (let gx = 0; gx < contourWidth - 1; gx++) {
          const x = gx * contourGridSize;
          const y = gy * contourGridSize;

          // Get the four corner values
          const tl = tempGrid[gy][gx];
          const tr = tempGrid[gy][gx + 1];
          const bl = tempGrid[gy + 1][gx];
          const br = tempGrid[gy + 1][gx + 1];

          // Skip if any corner is null
          if (tl === null || tr === null || bl === null || br === null) continue;

          // Determine which corners are above the threshold
          const tlAbove = tl >= contourTemp;
          const trAbove = tr >= contourTemp;
          const blAbove = bl >= contourTemp;
          const brAbove = br >= contourTemp;

          // Calculate marching squares case (0-15)
          const caseIndex =
            (tlAbove ? 8 : 0) +
            (trAbove ? 4 : 0) +
            (brAbove ? 2 : 0) +
            (blAbove ? 1 : 0);

          // Linear interpolation helper
          const lerp = (v1, v2, t1, t2, threshold) => {
            if (Math.abs(t2 - t1) < 0.001) return 0.5;
            return (threshold - t1) / (t2 - t1);
          };

          // Calculate edge intersection points
          const topT = lerp(x, x + contourGridSize, tl, tr, contourTemp);
          const rightT = lerp(y, y + contourGridSize, tr, br, contourTemp);
          const bottomT = lerp(x, x + contourGridSize, bl, br, contourTemp);
          const leftT = lerp(y, y + contourGridSize, tl, bl, contourTemp);

          const topX = x + topT * contourGridSize;
          const topY = y;
          const rightX = x + contourGridSize;
          const rightY = y + rightT * contourGridSize;
          const bottomX = x + bottomT * contourGridSize;
          const bottomY = y + contourGridSize;
          const leftX = x;
          const leftY = y + leftT * contourGridSize;

          // Draw line segments based on case
          switch (caseIndex) {
            case 1: case 14:
              ctx.moveTo(leftX, leftY);
              ctx.lineTo(bottomX, bottomY);
              break;
            case 2: case 13:
              ctx.moveTo(bottomX, bottomY);
              ctx.lineTo(rightX, rightY);
              break;
            case 3: case 12:
              ctx.moveTo(leftX, leftY);
              ctx.lineTo(rightX, rightY);
              break;
            case 4: case 11:
              ctx.moveTo(topX, topY);
              ctx.lineTo(rightX, rightY);
              break;
            case 5:
              ctx.moveTo(leftX, leftY);
              ctx.lineTo(topX, topY);
              ctx.moveTo(bottomX, bottomY);
              ctx.lineTo(rightX, rightY);
              break;
            case 6: case 9:
              ctx.moveTo(topX, topY);
              ctx.lineTo(bottomX, bottomY);
              break;
            case 7: case 8:
              ctx.moveTo(leftX, leftY);
              ctx.lineTo(topX, topY);
              break;
            case 10:
              ctx.moveTo(topX, topY);
              ctx.lineTo(rightX, rightY);
              ctx.moveTo(leftX, leftY);
              ctx.lineTo(bottomX, bottomY);
              break;
          }
        }
      }

      ctx.stroke();

      // Add labels for contour lines
      ctx.fillStyle = 'rgba(0, 0, 0, 0.8)';
      ctx.font = 'bold 12px Arial';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';

      // Draw labels at several positions along the contour
      const labelPositions = [0.2, 0.5, 0.8];
      for (const labelPos of labelPositions) {
        const labelX = width * labelPos;
        const labelY = height * 0.3;

        // Find nearest grid point
        const gx = Math.floor(labelX / contourGridSize);
        const gy = Math.floor(labelY / contourGridSize);

        if (gx >= 0 && gx < contourWidth && gy >= 0 && gy < contourHeight) {
          const temp = tempGrid[gy][gx];
          if (temp !== null && Math.abs(temp - contourTemp) < 5) {
            // Draw white background for label
            const label = `${contourTemp}°F`;
            const metrics = ctx.measureText(label);
            ctx.fillStyle = 'rgba(255, 255, 255, 0.9)';
            ctx.fillRect(labelX - metrics.width / 2 - 3, labelY - 8, metrics.width + 6, 16);

            // Draw label text
            ctx.fillStyle = 'rgba(0, 0, 0, 0.9)';
            ctx.fillText(label, labelX, labelY);
          }
        }
      }
    }

  }, [temperatureData, projection, width, height, tempRange]);

  return (
    <canvas
      ref={canvasRef}
      width={width}
      height={height}
      style={{
        position: 'absolute',
        top: 0,
        left: 0,
        pointerEvents: 'none',
        mixBlendMode: 'normal'
      }}
    />
  );
};

export default TemperatureCanvas;
