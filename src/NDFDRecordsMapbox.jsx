import React, { useState, useEffect, useRef, useCallback } from 'react';
import mapboxgl from 'mapbox-gl';
import 'mapbox-gl/dist/mapbox-gl.css';

// Set your Mapbox access token here
mapboxgl.accessToken = 'pk.eyJ1IjoibWF4dmVsb2NpdHkiLCJhIjoiY204bjdmMXV3MG9wbDJtcHczd3NrdWYweSJ9.BoHcO6T-ujYk3euVv00Xlg';

// API Configuration - uses environment variable in production, localhost in development
const API_BASE_URL = process.env.REACT_APP_API_URL || 'http://localhost:3001/api';

const recordTypes = {
  himax: {
    label: 'High Max',
    color: '#ff3333',
    description: 'Record highest maximum temperature',
    nearColor: '#ff3333',
    tieColor: '#8b0000',
    tieTextColor: '#ff5555',
    breakColor: '#FF00EA'
  },
  lomin: {
    label: 'Low Min',
    color: '#3388ff',
    description: 'Record lowest minimum temperature',
    nearColor: '#87ceeb',
    tieColor: '#00bfff',
    tieTextColor: '#00d4ff',
    breakColor: '#00008b'
  },
  lomax: {
    label: 'Low Max',
    color: '#66bbff',
    description: 'Record lowest maximum temperature',
    nearColor: '#87ceeb',
    tieColor: '#00bfff',
    tieTextColor: '#00d4ff',
    breakColor: '#00008b'
  },
  himin: {
    label: 'High Min',
    color: '#ff8833',
    description: 'Record highest minimum temperature',
    nearColor: '#ff8833',
    tieColor: '#cc6600',
    tieTextColor: '#ff8833',
    breakColor: '#994400'
  }
};

// Temperature to color function - returns RGB array
function tempToRGB(temp) {
  const stops = [
    [-40, [148, 0, 211]],
    [-20, [75, 0, 130]],
    [0, [0, 0, 205]],
    [10, [0, 102, 255]],
    [20, [0, 191, 255]],
    [32, [0, 206, 209]],
    [40, [46, 139, 87]],
    [50, [154, 205, 50]],
    [60, [255, 255, 0]],
    [70, [255, 165, 0]],
    [80, [255, 69, 0]],
    [90, [220, 20, 60]],
    [100, [255, 182, 193]],
    [110, [255, 255, 255]]
  ];

  if (temp <= stops[0][0]) return stops[0][1];
  if (temp >= stops[stops.length - 1][0]) return stops[stops.length - 1][1];

  for (let i = 0; i < stops.length - 1; i++) {
    if (temp >= stops[i][0] && temp <= stops[i + 1][0]) {
      const t = (temp - stops[i][0]) / (stops[i + 1][0] - stops[i][0]);
      return [
        Math.round(stops[i][1][0] + t * (stops[i + 1][1][0] - stops[i][1][0])),
        Math.round(stops[i][1][1] + t * (stops[i + 1][1][1] - stops[i][1][1])),
        Math.round(stops[i][1][2] + t * (stops[i + 1][1][2] - stops[i][1][2]))
      ];
    }
  }
  return [255, 255, 255];
}

// US States GeoJSON for clipping
const US_STATES_URL = 'https://raw.githubusercontent.com/PublicaMundi/MappingAPI/master/data/geojson/us-states.json';

const NDFDRecordsMapbox = () => {
  const mapContainer = useRef(null);
  const map = useRef(null);
  const statesGeoRef = useRef(null);
  const temperatureImageRef = useRef(null);
  const [selectedType, setSelectedType] = useState('himax');
  const [selectedDay, setSelectedDay] = useState(1);
  const [selectedStation, setSelectedStation] = useState(null);
  const [recordsData, setRecordsData] = useState(null);
  const [temperatureData, setTemperatureData] = useState([]);
  const [loading, setLoading] = useState(true);
  const [lastUpdated, setLastUpdated] = useState(null);
  const [mapLoaded, setMapLoaded] = useState(false);
  const [hoverStation, setHoverStation] = useState(null);
  const [popupPosition, setPopupPosition] = useState({ x: 20, y: 20 });
  const [isDragging, setIsDragging] = useState(false);
  const [dragOffset, setDragOffset] = useState({ x: 0, y: 0 });

  // Handle popup dragging
  useEffect(() => {
    const handleMouseMove = (e) => {
      if (isDragging) {
        const mapRect = mapContainer.current?.getBoundingClientRect();
        if (mapRect) {
          setPopupPosition({
            x: e.clientX - dragOffset.x,
            y: e.clientY - dragOffset.y
          });
        }
      }
    };

    const handleMouseUp = () => {
      setIsDragging(false);
    };

    if (isDragging) {
      window.addEventListener('mousemove', handleMouseMove);
      window.addEventListener('mouseup', handleMouseUp);
    }

    return () => {
      window.removeEventListener('mousemove', handleMouseMove);
      window.removeEventListener('mouseup', handleMouseUp);
    };
  }, [isDragging, dragOffset]);

  // Fetch US states GeoJSON for clipping
  useEffect(() => {
    fetch(US_STATES_URL)
      .then(res => res.json())
      .then(data => {
        statesGeoRef.current = data;
      })
      .catch(err => console.error('Failed to load states:', err));
  }, []);

  // Initialize map
  useEffect(() => {
    if (map.current) return;

    map.current = new mapboxgl.Map({
      container: mapContainer.current,
      style: 'mapbox://styles/mapbox/dark-v11',
      center: [-96, 38],
      zoom: 3.8,
      minZoom: 3,
      maxZoom: 10,
      projection: 'mercator' // Use 2D Mercator projection instead of 3D globe
    });

    map.current.addControl(new mapboxgl.NavigationControl(), 'top-right');

    map.current.on('load', () => {
      setMapLoaded(true);

      // Get the first symbol layer ID from the style to insert layers below labels
      const style = map.current.getStyle();
      let firstSymbolId;

      // Log all layers for debugging
      console.log('Available layers:', style.layers.map(l => ({ id: l.id, type: l.type })));

      for (const layer of style.layers) {
        if (layer.type === 'symbol') {
          firstSymbolId = layer.id;
          break;
        }
      }

      // Dynamically style ALL road layers in the style
      // Find all line layers that are roads and style them red
      style.layers.forEach(layer => {
        if (layer.type === 'line' && layer.id.includes('road')) {
          console.log('Found road layer:', layer.id);

          // Determine color based on road type
          let color = '#cc3333'; // Default red
          let width = ['interpolate', ['linear'], ['zoom'], 5, 1, 8, 2, 12, 4];

          if (layer.id.includes('motorway') || layer.id.includes('trunk') || layer.id.includes('highway')) {
            // Interstates/motorways - dark red, thicker
            color = '#8B0000';
            width = ['interpolate', ['linear'], ['zoom'], 4, 1, 6, 2, 8, 4, 12, 6];
          } else if (layer.id.includes('primary')) {
            color = '#cc3333';
            width = ['interpolate', ['linear'], ['zoom'], 6, 0.5, 8, 2, 12, 4];
          } else if (layer.id.includes('secondary') || layer.id.includes('tertiary')) {
            color = '#ff5555';
            width = ['interpolate', ['linear'], ['zoom'], 7, 0.5, 10, 1.5, 14, 3];
          } else if (layer.id.includes('street') || layer.id.includes('minor') || layer.id.includes('service')) {
            color = '#ff7777';
            width = ['interpolate', ['linear'], ['zoom'], 10, 0.5, 14, 1.5];
          }

          // Case layers (outlines) should be darker
          if (layer.id.includes('case')) {
            color = '#4a0000';
          }

          try {
            map.current.setPaintProperty(layer.id, 'line-color', color);
            map.current.setPaintProperty(layer.id, 'line-width', width);
            map.current.setPaintProperty(layer.id, 'line-opacity', 1);
          } catch (e) {
            console.log('Could not style layer:', layer.id, e.message);
          }
        }
      });

      // Dynamically style ALL symbol layers (labels) to be white and larger
      style.layers.forEach(layer => {
        if (layer.type === 'symbol') {
          try {
            // Make text white with dark halo
            map.current.setPaintProperty(layer.id, 'text-color', '#ffffff');
            map.current.setPaintProperty(layer.id, 'text-halo-color', 'rgba(0, 0, 0, 0.9)');
            map.current.setPaintProperty(layer.id, 'text-halo-width', 2);

            // Increase text size
            map.current.setLayoutProperty(layer.id, 'text-size',
              ['interpolate', ['linear'], ['zoom'],
                4, 11,
                6, 13,
                8, 15,
                10, 17,
                12, 19
              ]
            );
            console.log('Styled label layer:', layer.id);
          } catch (e) {
            // Some symbol layers might not have text properties
          }
        }
      });

      // Add US states source
      map.current.addSource('states', {
        type: 'geojson',
        data: US_STATES_URL
      });

      // State fill (transparent - just for layer ordering) - ADD BELOW LABELS
      map.current.addLayer({
        id: 'state-fill',
        type: 'fill',
        source: 'states',
        paint: {
          'fill-color': 'rgba(0, 0, 0, 0)',
          'fill-outline-color': 'rgba(255, 255, 255, 0.5)'
        }
      }, firstSymbolId); // Insert below all symbol/label layers

      // State borders - ADD BELOW LABELS
      map.current.addLayer({
        id: 'state-borders',
        type: 'line',
        source: 'states',
        paint: {
          'line-color': 'rgba(255, 255, 255, 0.6)',
          'line-width': 1.5
        }
      }, firstSymbolId); // Insert below all symbol/label layers
    });

    return () => {
      if (map.current) {
        map.current.remove();
        map.current = null;
      }
    };
  }, []);

  // Fetch records data
  useEffect(() => {
    async function fetchData() {
      try {
        setLoading(true);
        const response = await fetch(`${API_BASE_URL}/records`);
        if (response.ok) {
          const result = await response.json();
          setRecordsData(result.data || result);
          setLastUpdated(new Date());
        }
      } catch (err) {
        console.error('Failed to fetch records:', err);
      } finally {
        setLoading(false);
      }
    }
    fetchData();
  }, []);

  // Fetch temperature data
  useEffect(() => {
    async function fetchTemperatureData() {
      try {
        const tempType = (selectedType === 'himin' || selectedType === 'lomin') ? 'low' : 'high';
        const response = await fetch(`${API_BASE_URL}/temperature-grid/${selectedDay}?type=${tempType}`);
        if (response.ok) {
          const result = await response.json();
          setTemperatureData(result.points || []);
        }
      } catch (err) {
        console.error('Failed to fetch temperature data:', err);
      }
    }

    if (recordsData) {
      fetchTemperatureData();
    }
  }, [selectedDay, selectedType, recordsData]);

  // Get station color based on record status
  const getStationColor = useCallback((station, type) => {
    const typeConfig = recordTypes[type];
    const diff = station.diff;

    if (type === 'himax' || type === 'himin') {
      if (diff > 0) return typeConfig.breakColor;
      if (diff === 0) return typeConfig.tieColor;
      return typeConfig.nearColor;
    } else {
      if (diff < 0) return typeConfig.breakColor;
      if (diff === 0) return typeConfig.tieColor;
      return typeConfig.nearColor;
    }
  }, []);

  // Check if a point is inside CONUS (simple bounding box + exclude Alaska/Hawaii regions)
  const isInCONUS = useCallback((lon, lat) => {
    // Basic CONUS bounds
    if (lat < 24 || lat > 49.5 || lon < -125 || lon > -66) return false;
    return true;
  }, []);

  // Helper function: convert lat to Web Mercator Y
  const latToMercatorY = (lat) => {
    const latRad = lat * Math.PI / 180;
    return Math.log(Math.tan(Math.PI / 4 + latRad / 2));
  };

  // Helper function: convert Web Mercator Y to lat
  const mercatorYToLat = (y) => {
    return (2 * Math.atan(Math.exp(y)) - Math.PI / 2) * 180 / Math.PI;
  };

  // Generate temperature image and add as Mapbox layer (proper layer ordering)
  useEffect(() => {
    if (!map.current || !mapLoaded || temperatureData.length === 0) return;

    // CONUS bounds for the image - must match the actual data from server
    // Server returns: lat 24-50, lon -125 to -66
    const bounds = {
      west: -125,
      east: -66,
      north: 50,
      south: 24
    };

    // Convert bounds to Mercator Y coordinates for proper image generation
    const mercatorNorth = latToMercatorY(bounds.north);
    const mercatorSouth = latToMercatorY(bounds.south);

    // Create off-screen canvas for temperature grid
    // Use moderate resolution for interpolation, then upscale for quality
    const canvas = document.createElement('canvas');
    const baseWidth = 600; // Reduced resolution for faster interpolation
    const mercatorHeight = mercatorNorth - mercatorSouth;
    const lonRange = bounds.east - bounds.west;
    const baseHeight = Math.round(baseWidth * mercatorHeight / (lonRange * Math.PI / 180));

    // Create a smaller canvas for interpolation
    const interpCanvas = document.createElement('canvas');
    interpCanvas.width = baseWidth;
    interpCanvas.height = baseHeight;
    const interpCtx = interpCanvas.getContext('2d');

    // Final output canvas (higher resolution)
    const width = 1200;
    const height = Math.round(width * mercatorHeight / (lonRange * Math.PI / 180));
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';

    // Create ImageData for interpolation (smaller size for speed)
    const interpImageData = interpCtx.createImageData(baseWidth, baseHeight);
    const interpData = interpImageData.data;

    // Use ALL temperature points for interpolation
    const conusPoints = temperatureData;

    // Build a spatial index for faster lookups (grid-based)
    const gridCellSize = 2; // degrees per cell
    const spatialGrid = {};
    for (const point of conusPoints) {
      const cellX = Math.floor((point.lon + 180) / gridCellSize);
      const cellY = Math.floor((point.lat + 90) / gridCellSize);
      const key = `${cellX},${cellY}`;
      if (!spatialGrid[key]) spatialGrid[key] = [];
      spatialGrid[key].push(point);
    }

    // IDW interpolation parameters - tuned for smoother output
    const power = 2; // Slightly lower power for smoother gradients
    const maxDistDegrees = 4; // Larger influence for fewer points

    // Interpolate on the smaller canvas for speed
    for (let py = 0; py < baseHeight; py++) {
      for (let px = 0; px < baseWidth; px++) {
        const lon = bounds.west + ((px + 0.5) / baseWidth) * (bounds.east - bounds.west);
        const mercatorY = mercatorNorth - ((py + 0.5) / baseHeight) * mercatorHeight;
        const lat = mercatorYToLat(mercatorY);

        const cellX = Math.floor((lon + 180) / gridCellSize);
        const cellY = Math.floor((lat + 90) / gridCellSize);

        // Collect nearby points
        const nearbyPoints = [];
        for (let dx = -2; dx <= 2; dx++) {
          for (let dy = -2; dy <= 2; dy++) {
            const key = `${cellX + dx},${cellY + dy}`;
            if (spatialGrid[key]) {
              nearbyPoints.push(...spatialGrid[key]);
            }
          }
        }

        let weightSum = 0;
        let tempSum = 0;
        let hasPoint = false;

        for (const point of nearbyPoints) {
          const dLon = lon - point.lon;
          const dLat = lat - point.lat;
          const dist = Math.sqrt(dLon * dLon + dLat * dLat);

          if (dist < maxDistDegrees) {
            hasPoint = true;
            if (dist < 0.01) {
              tempSum = point.temp;
              weightSum = 1;
              break;
            }
            const weight = 1 / Math.pow(dist, power);
            weightSum += weight;
            tempSum += weight * point.temp;
          }
        }

        const idx = (py * baseWidth + px) * 4;

        if (hasPoint && weightSum > 0) {
          const temp = tempSum / weightSum;
          const rgb = tempToRGB(temp);
          interpData[idx] = rgb[0];
          interpData[idx + 1] = rgb[1];
          interpData[idx + 2] = rgb[2];
          interpData[idx + 3] = 220;
        } else {
          interpData[idx + 3] = 0;
        }
      }
    }

    // Put interpolated data on small canvas
    interpCtx.putImageData(interpImageData, 0, 0);

    // Scale up to final canvas with smooth interpolation
    ctx.drawImage(interpCanvas, 0, 0, baseWidth, baseHeight, 0, 0, width, height);

    // Get the upscaled image data for masking
    const imageData = ctx.getImageData(0, 0, width, height);
    const data = imageData.data;

    // Apply CONUS mask using states GeoJSON
    if (statesGeoRef.current) {
      const maskCanvas = document.createElement('canvas');
      maskCanvas.width = width;
      maskCanvas.height = height;
      const maskCtx = maskCanvas.getContext('2d');

      // Draw white mask for CONUS states
      maskCtx.fillStyle = 'white';
      statesGeoRef.current.features.forEach(feature => {
        const stateName = feature.properties.name;
        if (stateName === 'Alaska' || stateName === 'Hawaii') return;

        const coords = feature.geometry.type === 'Polygon'
          ? [feature.geometry.coordinates]
          : feature.geometry.coordinates;

        coords.forEach(polygon => {
          polygon.forEach((ring) => {
            maskCtx.beginPath();
            ring.forEach((coord, i) => {
              // Convert geo coordinates to pixel coordinates using Mercator projection
              const x = ((coord[0] - bounds.west) / (bounds.east - bounds.west)) * width;
              // Use Mercator Y for proper alignment in 2D projection
              const coordMercatorY = latToMercatorY(coord[1]);
              const y = ((mercatorNorth - coordMercatorY) / mercatorHeight) * height;
              if (i === 0) {
                maskCtx.moveTo(x, y);
              } else {
                maskCtx.lineTo(x, y);
              }
            });
            maskCtx.closePath();
            maskCtx.fill();
          });
        });
      });

      // Apply mask - set alpha to 0 where mask is black
      const maskData = maskCtx.getImageData(0, 0, width, height).data;
      for (let i = 0; i < data.length; i += 4) {
        if (maskData[i] === 0) { // Black pixel in mask
          data[i + 3] = 0; // Make transparent
        }
      }
      ctx.putImageData(imageData, 0, 0);
    }

    // Convert canvas to data URL
    const dataUrl = canvas.toDataURL('image/png');
    temperatureImageRef.current = dataUrl;

    // Add or update the image source and layer
    if (map.current.getSource('temperature-image')) {
      // Update existing source
      map.current.removeLayer('temperature-layer');
      map.current.removeSource('temperature-image');
    }

    map.current.addSource('temperature-image', {
      type: 'image',
      url: dataUrl,
      coordinates: [
        [bounds.west, bounds.north], // top-left
        [bounds.east, bounds.north], // top-right
        [bounds.east, bounds.south], // bottom-right
        [bounds.west, bounds.south]  // bottom-left
      ]
    });

    // Find the first symbol layer to insert our layers below the built-in labels
    const style = map.current.getStyle();
    let firstSymbolId;
    for (const layer of style.layers) {
      if (layer.type === 'symbol') {
        firstSymbolId = layer.id;
        break;
      }
    }

    // Add temperature layer at the bottom
    map.current.addLayer({
      id: 'temperature-layer',
      type: 'raster',
      source: 'temperature-image',
      paint: {
        'raster-opacity': 0.85,
        'raster-fade-duration': 0
      }
    }, 'state-fill'); // Insert below our state layers

    // Move all road and label layers above the temperature layer
    // Get all current layers and move line/symbol layers to top
    const currentStyle = map.current.getStyle();

    // First, move state borders
    if (map.current.getLayer('state-borders')) {
      map.current.moveLayer('state-borders');
    }

    // Move all road layers (line type with 'road' in ID) above temperature
    const roadLayers = currentStyle.layers
      .filter(l => l.type === 'line' && l.id.includes('road'))
      .map(l => l.id);

    console.log('Moving road layers above temperature:', roadLayers);

    roadLayers.forEach(layerId => {
      if (map.current.getLayer(layerId)) {
        try {
          map.current.moveLayer(layerId);
        } catch (e) {
          // Ignore errors
        }
      }
    });

    // Move all symbol layers (labels) above roads
    const symbolLayers = currentStyle.layers
      .filter(l => l.type === 'symbol')
      .map(l => l.id);

    console.log('Moving label layers above roads:', symbolLayers.length);

    symbolLayers.forEach(layerId => {
      if (map.current.getLayer(layerId)) {
        try {
          map.current.moveLayer(layerId);
        } catch (e) {
          // Ignore errors
        }
      }
    });

    // Finally, move station layers to the very top (if they exist)
    ['station-glow', 'station-circles', 'station-highlight'].forEach(layerId => {
      if (map.current.getLayer(layerId)) {
        try {
          map.current.moveLayer(layerId);
        } catch (e) {
          // Ignore errors
        }
      }
    });

  }, [temperatureData, mapLoaded, isInCONUS]);

  // Update station markers using Mapbox GeoJSON source and layers
  useEffect(() => {
    if (!map.current || !mapLoaded || !recordsData) return;

    const dayKey = `d${selectedDay}`;
    const currentData = recordsData[dayKey]?.[selectedType] || [];

    console.log(`Updating ${currentData.length} stations for ${dayKey}/${selectedType}`);

    // Create GeoJSON from station data
    const geojson = {
      type: 'FeatureCollection',
      features: currentData.map(station => {
        const color = getStationColor(station, selectedType);
        return {
          type: 'Feature',
          geometry: {
            type: 'Point',
            coordinates: [parseFloat(station.lon), parseFloat(station.lat)]
          },
          properties: {
            id: station.id,
            city: station.city,
            fcstTemp: station.fcstTemp,
            recordTemp: station.recordTemp,
            recordYear: station.recordYear,
            diff: station.diff,
            color: color
          }
        };
      }).filter(f => !isNaN(f.geometry.coordinates[0]) && !isNaN(f.geometry.coordinates[1]))
    };

    // Add or update source
    if (map.current.getSource('stations')) {
      map.current.getSource('stations').setData(geojson);
    } else {
      map.current.addSource('stations', {
        type: 'geojson',
        data: geojson
      });

      // Add glow layer (larger, blurred circles behind) - ON TOP of everything
      map.current.addLayer({
        id: 'station-glow',
        type: 'circle',
        source: 'stations',
        paint: {
          'circle-radius': 18,
          'circle-color': ['get', 'color'],
          'circle-opacity': 0.4,
          'circle-blur': 1
        }
      }); // No beforeId = add to top

      // Add main circle layer - ON TOP of everything
      map.current.addLayer({
        id: 'station-circles',
        type: 'circle',
        source: 'stations',
        paint: {
          'circle-radius': 10,
          'circle-color': ['get', 'color'],
          'circle-stroke-width': 2,
          'circle-stroke-color': '#ffffff'
        }
      }); // No beforeId = add to top

      // Add inner highlight - ON TOP of everything
      map.current.addLayer({
        id: 'station-highlight',
        type: 'circle',
        source: 'stations',
        paint: {
          'circle-radius': 3,
          'circle-color': '#ffffff',
          'circle-opacity': 0.7
        }
      }); // No beforeId = add to top

      // Click handler for stations
      map.current.on('click', 'station-circles', (e) => {
        if (e.features && e.features.length > 0) {
          const props = e.features[0].properties;
          // Set popup position near the click point
          setPopupPosition({
            x: e.point.x + 20,
            y: e.point.y - 100
          });
          setSelectedStation({
            id: props.id,
            city: props.city,
            fcstTemp: props.fcstTemp,
            recordTemp: props.recordTemp,
            recordYear: props.recordYear,
            diff: props.diff
          });
        }
      });

      // Hover handler for tooltip
      map.current.on('mousemove', 'station-circles', (e) => {
        if (e.features && e.features.length > 0) {
          const props = e.features[0].properties;
          map.current.getCanvas().style.cursor = 'pointer';
          setHoverStation({
            id: props.id,
            city: props.city,
            fcstTemp: props.fcstTemp,
            recordTemp: props.recordTemp,
            recordYear: props.recordYear,
            diff: props.diff,
            x: e.point.x,
            y: e.point.y
          });
        }
      });

      map.current.on('mouseleave', 'station-circles', () => {
        map.current.getCanvas().style.cursor = '';
        setHoverStation(null);
      });
    }
  }, [recordsData, selectedDay, selectedType, mapLoaded, getStationColor]);

  // Calculate counts for summary table
  const totalCounts = {};
  if (recordsData) {
    for (let d = 1; d <= 7; d++) {
      const dayKey = `d${d}`;
      totalCounts[dayKey] = {
        himax: recordsData[dayKey]?.himax?.length || 0,
        lomin: recordsData[dayKey]?.lomin?.length || 0,
        lomax: recordsData[dayKey]?.lomax?.length || 0,
        himin: recordsData[dayKey]?.himin?.length || 0
      };
    }
  }

  // Get total records for a day
  const getDayTotal = (day) => {
    const dayKey = `d${day}`;
    const counts = totalCounts[dayKey];
    if (!counts) return 0;
    return counts.himax + counts.lomin + counts.lomax + counts.himin;
  };

  // Calculate breaking/tied/near counts for selected type and day
  const getRecordStatusCounts = () => {
    if (!recordsData) return { breaking: 0, tied: 0, near: 0 };

    const dayKey = `d${selectedDay}`;
    const stations = recordsData[dayKey]?.[selectedType] || [];

    let breaking = 0;
    let tied = 0;
    let near = 0;

    stations.forEach(station => {
      const diff = station.diff;
      if (selectedType === 'himax' || selectedType === 'himin') {
        // For high records: positive diff = breaking, 0 = tied, negative = near
        if (diff > 0) breaking++;
        else if (diff === 0) tied++;
        else near++;
      } else {
        // For low records: negative diff = breaking, 0 = tied, positive = near
        if (diff < 0) breaking++;
        else if (diff === 0) tied++;
        else near++;
      }
    });

    return { breaking, tied, near };
  };

  const recordStatusCounts = getRecordStatusCounts();

  // Calculate the actual date for the selected forecast day
  const getForecastDate = (dayOffset) => {
    const date = new Date();
    date.setDate(date.getDate() + dayOffset - 1); // Day 1 = today
    return date.toLocaleDateString('en-US', {
      weekday: 'long',
      month: 'long',
      day: 'numeric',
      year: 'numeric'
    });
  };

  return (
    <div style={{
      backgroundColor: '#0a0a0a',
      color: '#f0f0f0',
      minHeight: '100vh',
      fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif'
    }}>
      {/* Header */}
      <header style={{
        background: 'linear-gradient(135deg, #1a1a2e 0%, #16213e 50%, #0f3460 100%)',
        padding: '24px 0',
        borderBottom: '2px solid #333'
      }}>
        <div style={{ maxWidth: '1400px', margin: '0 auto', padding: '0 20px', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <div>
            <h1 style={{
              fontSize: '2rem',
              fontWeight: '800',
              marginBottom: '8px',
              background: 'linear-gradient(90deg, #fff, #aaa)',
              WebkitBackgroundClip: 'text',
              WebkitTextFillColor: 'transparent'
            }}>
              Temperature Records Tracker
            </h1>
            <p style={{ color: '#888', fontSize: '0.9rem' }}>
              National Digital Forecast Database • GFS Model Data
              {lastUpdated && ` • Updated: ${lastUpdated.toLocaleTimeString()}`}
            </p>
          </div>
          <img
            src="/logo.png"
            alt="Accurate • Honest • Reliable"
            style={{
              height: '60px',
              objectFit: 'contain',
              filter: 'drop-shadow(0 2px 4px rgba(0,0,0,0.3))'
            }}
          />
        </div>
      </header>

      {/* Controls */}
      <div style={{
        backgroundColor: '#111',
        borderBottom: '1px solid #333',
        padding: '16px 0'
      }}>
        <div style={{ maxWidth: '1400px', margin: '0 auto', padding: '0 20px' }}>
          <div style={{ display: 'flex', gap: '24px', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between' }}>
            <div style={{ display: 'flex', gap: '24px', flexWrap: 'wrap', alignItems: 'center' }}>
              {/* Record Type Selector */}
              <div>
                <label style={{ display: 'block', fontSize: '0.75rem', color: '#888', marginBottom: '6px', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
                  Record Type
                </label>
                <div style={{ display: 'flex', gap: '8px' }}>
                  {Object.entries(recordTypes).map(([key, { label, color }]) => (
                    <button
                      key={key}
                      onClick={() => setSelectedType(key)}
                      style={{
                        padding: '10px 18px',
                        borderRadius: '8px',
                        border: selectedType === key ? `2px solid ${color}` : '2px solid #333',
                        backgroundColor: selectedType === key ? `${color}22` : '#1a1a1a',
                        color: selectedType === key ? color : '#888',
                        cursor: 'pointer',
                        fontWeight: '600',
                        fontSize: '0.85rem',
                        transition: 'all 0.2s ease'
                      }}
                    >
                      {label}
                    </button>
                  ))}
                </div>
                {/* Record Status Counts */}
                <div style={{
                  display: 'flex',
                  gap: '16px',
                  marginTop: '10px',
                  padding: '8px 12px',
                  backgroundColor: 'rgba(0,0,0,0.3)',
                  borderRadius: '8px',
                  border: `1px solid ${recordTypes[selectedType].color}33`
                }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                    <span style={{
                      width: '12px',
                      height: '12px',
                      borderRadius: '50%',
                      backgroundColor: recordTypes[selectedType].breakColor,
                      boxShadow: `0 0 8px ${recordTypes[selectedType].breakColor}`,
                      display: 'inline-block'
                    }}></span>
                    <span style={{ fontSize: '0.8rem', color: '#aaa' }}>Breaking:</span>
                    <span style={{
                      fontSize: '0.95rem',
                      fontWeight: '700',
                      color: recordTypes[selectedType].breakColor,
                      textShadow: `0 0 8px ${recordTypes[selectedType].breakColor}40`
                    }}>
                      {recordStatusCounts.breaking}
                    </span>
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                    <span style={{
                      width: '12px',
                      height: '12px',
                      borderRadius: '50%',
                      backgroundColor: recordTypes[selectedType].tieColor,
                      boxShadow: `0 0 8px ${recordTypes[selectedType].tieColor}`,
                      display: 'inline-block'
                    }}></span>
                    <span style={{ fontSize: '0.8rem', color: '#aaa' }}>Tied:</span>
                    <span style={{
                      fontSize: '0.95rem',
                      fontWeight: '700',
                      color: recordTypes[selectedType].tieTextColor,
                      textShadow: `0 0 8px ${recordTypes[selectedType].tieColor}40`
                    }}>
                      {recordStatusCounts.tied}
                    </span>
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                    <span style={{
                      width: '12px',
                      height: '12px',
                      borderRadius: '50%',
                      backgroundColor: recordTypes[selectedType].nearColor,
                      boxShadow: `0 0 8px ${recordTypes[selectedType].nearColor}`,
                      display: 'inline-block'
                    }}></span>
                    <span style={{ fontSize: '0.8rem', color: '#aaa' }}>Near:</span>
                    <span style={{
                      fontSize: '0.95rem',
                      fontWeight: '700',
                      color: recordTypes[selectedType].nearColor,
                      textShadow: `0 0 8px ${recordTypes[selectedType].nearColor}40`
                    }}>
                      {recordStatusCounts.near}
                    </span>
                  </div>
                </div>
              </div>

              {/* Day Selector */}
              <div>
                <label style={{ display: 'block', fontSize: '0.75rem', color: '#888', marginBottom: '6px', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
                  Forecast Day
                </label>
                <div style={{ display: 'flex', gap: '6px' }}>
                  {[1, 2, 3, 4, 5, 6, 7].map(day => {
                    const total = getDayTotal(day);
                    return (
                      <button
                        key={day}
                        onClick={() => setSelectedDay(day)}
                        style={{
                          minWidth: '50px',
                          height: '42px',
                          padding: '0 8px',
                          borderRadius: '8px',
                          border: selectedDay === day ? '2px solid #4a9eff' : '2px solid #333',
                          backgroundColor: selectedDay === day ? '#4a9eff22' : '#1a1a1a',
                          color: selectedDay === day ? '#4a9eff' : '#888',
                          cursor: 'pointer',
                          fontWeight: '700',
                          fontSize: '0.9rem',
                          display: 'flex',
                          flexDirection: 'column',
                          alignItems: 'center',
                          justifyContent: 'center',
                          lineHeight: '1.1'
                        }}
                      >
                        <span>D{day}</span>
                        <span style={{ fontSize: '0.65rem', opacity: 0.7 }}>({total})</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            {/* Forecast Date Display */}
            <div style={{
              textAlign: 'right',
              padding: '8px 16px',
              backgroundColor: '#1a1a1a',
              borderRadius: '8px',
              border: '2px solid #333'
            }}>
              <label style={{ display: 'block', fontSize: '0.75rem', color: '#888', marginBottom: '4px', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
                Forecast Date
              </label>
              <div style={{
                fontSize: '1.1rem',
                fontWeight: '600',
                color: '#4a9eff'
              }}>
                {getForecastDate(selectedDay)}
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Map Container */}
      <div style={{ maxWidth: '1400px', margin: '0 auto', padding: '20px' }}>
        <div style={{ position: 'relative', borderRadius: '12px', overflow: 'hidden', border: '2px solid #333' }}>
          <div
            ref={mapContainer}
            style={{ width: '100%', height: '80vh', minHeight: '600px' }}
          />

          {/* Loading Overlay */}
          {loading && (
            <div style={{
              position: 'absolute',
              inset: 0,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              backgroundColor: 'rgba(0,0,0,0.8)',
              zIndex: 100
            }}>
              <div style={{ textAlign: 'center' }}>
                <div style={{
                  width: '48px',
                  height: '48px',
                  border: '4px solid #fff',
                  borderTopColor: 'transparent',
                  borderRadius: '50%',
                  margin: '0 auto 16px',
                  animation: 'spin 1s linear infinite'
                }} />
                <div style={{ fontSize: '1.2rem' }}>Loading NDFD records...</div>
              </div>
            </div>
          )}

          {/* Hover Tooltip */}
          {hoverStation && !selectedStation && (
            <div style={{
              position: 'absolute',
              left: hoverStation.x + 15,
              top: hoverStation.y - 80,
              backgroundColor: 'rgba(0,0,0,0.9)',
              borderRadius: '8px',
              padding: '10px 14px',
              border: `2px solid ${recordTypes[selectedType].color}`,
              boxShadow: '0 4px 16px rgba(0,0,0,0.4)',
              zIndex: 1000,
              pointerEvents: 'none',
              whiteSpace: 'nowrap'
            }}>
              <div style={{ fontWeight: '700', fontSize: '0.95rem', marginBottom: '4px' }}>
                {hoverStation.city}
              </div>
              <div style={{ fontSize: '0.85rem', color: '#ccc' }}>
                Forecast: <span style={{ color: recordTypes[selectedType].color, fontWeight: '600' }}>{hoverStation.fcstTemp}°F</span>
              </div>
              <div style={{ fontSize: '0.85rem', color: '#ccc' }}>
                Record: {hoverStation.recordTemp}°F ({hoverStation.recordYear})
              </div>
              <div style={{ fontSize: '0.85rem', marginTop: '2px' }}>
                <span style={{
                  fontWeight: '700',
                  color: hoverStation.diff > 0 ? '#ff3333' : hoverStation.diff < 0 ? '#3388ff' : '#ffcc00'
                }}>
                  {hoverStation.diff > 0 ? '+' : ''}{hoverStation.diff}°F
                </span>
                <span style={{ color: '#888', marginLeft: '6px' }}>
                  {hoverStation.diff > 0 ? '(Breaking!)' : hoverStation.diff === 0 ? '(Tying!)' : '(Near)'}
                </span>
              </div>
            </div>
          )}

          {/* Station Detail Popup - Draggable */}
          {selectedStation && (
            <div
              style={{
                position: 'absolute',
                left: popupPosition.x,
                top: popupPosition.y,
                backgroundColor: 'rgba(0,0,0,0.95)',
                borderRadius: '12px',
                padding: '20px',
                minWidth: '280px',
                border: `2px solid ${recordTypes[selectedType].color}`,
                boxShadow: '0 8px 32px rgba(0,0,0,0.5)',
                zIndex: 1000,
                cursor: isDragging ? 'grabbing' : 'default'
              }}
            >
              {/* Draggable header */}
              <div
                style={{
                  position: 'absolute',
                  top: 0,
                  left: 0,
                  right: 0,
                  height: '36px',
                  cursor: 'grab',
                  borderRadius: '12px 12px 0 0'
                }}
                onMouseDown={(e) => {
                  setIsDragging(true);
                  setDragOffset({
                    x: e.clientX - popupPosition.x,
                    y: e.clientY - popupPosition.y
                  });
                }}
              />
              <button
                onClick={() => setSelectedStation(null)}
                style={{
                  position: 'absolute',
                  top: '8px',
                  right: '8px',
                  width: '28px',
                  height: '28px',
                  borderRadius: '50%',
                  border: 'none',
                  backgroundColor: '#333',
                  color: '#fff',
                  cursor: 'pointer',
                  fontSize: '16px',
                  zIndex: 10
                }}
              >
                ×
              </button>
              <div style={{
                fontSize: '0.7rem',
                color: '#666',
                marginBottom: '8px',
                textTransform: 'uppercase',
                letterSpacing: '0.05em'
              }}>
                Drag to move
              </div>
              <h3 style={{ marginBottom: '8px', fontSize: '1.2rem', fontWeight: '700' }}>
                {selectedStation.city}
              </h3>
              <p style={{ color: '#888', fontSize: '0.85rem', marginBottom: '12px' }}>
                Station ID: {selectedStation.id}
              </p>
              <div style={{ display: 'grid', gap: '10px', fontSize: '0.95rem' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <span style={{ color: '#888' }}>Forecast:</span>
                  <span style={{ fontWeight: '700', color: recordTypes[selectedType].color, fontSize: '1.1rem' }}>
                    {selectedStation.fcstTemp}°F
                  </span>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <span style={{ color: '#888' }}>Record:</span>
                  <span style={{ fontWeight: '600' }}>{selectedStation.recordTemp}°F ({selectedStation.recordYear})</span>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <span style={{ color: '#888' }}>Difference:</span>
                  <span style={{
                    fontWeight: '700',
                    fontSize: '1.1rem',
                    color: selectedStation.diff > 0 ? '#ff3333' : selectedStation.diff < 0 ? '#3388ff' : '#ffcc00'
                  }}>
                    {selectedStation.diff > 0 ? '+' : ''}{selectedStation.diff}°F
                  </span>
                </div>
                <div style={{
                  marginTop: '8px',
                  padding: '8px 12px',
                  backgroundColor: selectedStation.diff > 0 ? 'rgba(255,51,51,0.15)' : selectedStation.diff === 0 ? 'rgba(255,204,0,0.15)' : 'rgba(51,136,255,0.15)',
                  borderRadius: '6px',
                  textAlign: 'center',
                  fontWeight: '600',
                  color: selectedStation.diff > 0 ? '#ff3333' : selectedStation.diff === 0 ? '#ffcc00' : '#3388ff'
                }}>
                  {selectedStation.diff > 0 ? 'BREAKING RECORD!' : selectedStation.diff === 0 ? 'TYING RECORD!' : 'NEAR RECORD'}
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Summary Table */}
        <div style={{
          marginTop: '24px',
          background: 'linear-gradient(145deg, #1a1a2e 0%, #16213e 100%)',
          borderRadius: '16px',
          padding: '24px',
          border: '2px solid #333',
          boxShadow: '0 8px 32px rgba(0,0,0,0.4)'
        }}>
          <h3 style={{
            marginBottom: '20px',
            fontSize: '1.2rem',
            fontWeight: '700',
            background: 'linear-gradient(90deg, #4a9eff, #00d4ff)',
            WebkitBackgroundClip: 'text',
            WebkitTextFillColor: 'transparent',
            display: 'flex',
            alignItems: 'center',
            gap: '10px'
          }}>
            <span style={{ fontSize: '1.4rem' }}>📊</span> Records Summary
          </h3>
          <div style={{
            overflowX: 'auto',
            borderRadius: '12px',
            border: '1px solid #333'
          }}>
            <table style={{ width: '100%', borderCollapse: 'separate', borderSpacing: 0 }}>
              <thead>
                <tr style={{ background: 'linear-gradient(180deg, #2a2a4a 0%, #1a1a3a 100%)' }}>
                  <th style={{
                    padding: '16px 20px',
                    textAlign: 'left',
                    color: '#aaa',
                    fontWeight: '600',
                    fontSize: '0.85rem',
                    textTransform: 'uppercase',
                    letterSpacing: '0.05em',
                    borderBottom: '2px solid #4a9eff'
                  }}>Record Type</th>
                  {[1,2,3,4,5,6,7].map(d => (
                    <th key={d} style={{
                      padding: '16px 12px',
                      textAlign: 'center',
                      color: selectedDay === d ? '#4a9eff' : '#888',
                      fontWeight: selectedDay === d ? '800' : '600',
                      fontSize: selectedDay === d ? '1rem' : '0.9rem',
                      borderBottom: selectedDay === d ? '2px solid #4a9eff' : '2px solid #333',
                      background: selectedDay === d ? 'rgba(74, 158, 255, 0.1)' : 'transparent',
                      transition: 'all 0.2s ease'
                    }}>
                      Day {d}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {Object.entries(recordTypes).map(([key, { label, color }], index) => (
                  <tr key={key} style={{
                    background: index % 2 === 0 ? 'rgba(255,255,255,0.02)' : 'transparent',
                    transition: 'background 0.2s ease'
                  }}>
                    <td style={{
                      padding: '14px 20px',
                      fontWeight: '700',
                      color,
                      borderBottom: '1px solid #2a2a3a',
                      display: 'flex',
                      alignItems: 'center',
                      gap: '8px'
                    }}>
                      <span style={{
                        width: '10px',
                        height: '10px',
                        borderRadius: '50%',
                        backgroundColor: color,
                        boxShadow: `0 0 8px ${color}`,
                        display: 'inline-block'
                      }}></span>
                      {label}
                    </td>
                    {[1,2,3,4,5,6,7].map(d => {
                      const count = totalCounts[`d${d}`]?.[key] || 0;
                      return (
                        <td
                          key={d}
                          style={{
                            padding: '14px 12px',
                            textAlign: 'center',
                            backgroundColor: selectedDay === d ? 'rgba(74, 158, 255, 0.15)' : 'transparent',
                            fontWeight: count > 0 ? '700' : '400',
                            fontSize: count > 0 ? '1.1rem' : '0.95rem',
                            color: count > 0 ? color : '#444',
                            borderBottom: '1px solid #2a2a3a',
                            transition: 'all 0.2s ease',
                            textShadow: count > 0 ? `0 0 10px ${color}40` : 'none'
                          }}
                        >
                          {count > 0 ? count : '—'}
                        </td>
                      );
                    })}
                  </tr>
                ))}
                {/* Total row */}
                <tr style={{ background: 'linear-gradient(180deg, #1a1a3a 0%, #2a2a4a 100%)' }}>
                  <td style={{
                    padding: '16px 20px',
                    fontWeight: '800',
                    color: '#fff',
                    borderTop: '2px solid #4a9eff',
                    fontSize: '0.95rem'
                  }}>
                    TOTAL
                  </td>
                  {[1,2,3,4,5,6,7].map(d => {
                    const total = getDayTotal(d);
                    return (
                      <td
                        key={d}
                        style={{
                          padding: '16px 12px',
                          textAlign: 'center',
                          backgroundColor: selectedDay === d ? 'rgba(74, 158, 255, 0.2)' : 'transparent',
                          fontWeight: '800',
                          fontSize: total > 0 ? '1.2rem' : '0.95rem',
                          color: total > 0 ? '#4a9eff' : '#444',
                          borderTop: '2px solid #4a9eff',
                          textShadow: total > 0 ? '0 0 10px rgba(74, 158, 255, 0.5)' : 'none'
                        }}
                      >
                        {total > 0 ? total : '—'}
                      </td>
                    );
                  })}
                </tr>
              </tbody>
            </table>
          </div>
        </div>

        {/* Temperature Legend */}
        <div style={{
          marginTop: '16px',
          backgroundColor: '#1a1a1a',
          borderRadius: '12px',
          padding: '20px',
          border: '1px solid #2a2a2a'
        }}>
          <p style={{
            fontSize: '0.85rem',
            color: '#aaa',
            marginBottom: '12px',
            fontWeight: '600',
            textTransform: 'uppercase',
            letterSpacing: '0.05em'
          }}>
            Temperature Range (°F)
          </p>
          <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
            <span style={{ fontSize: '0.9rem', color: '#fff', fontWeight: '700', minWidth: '40px' }}>
              -40°
            </span>
            <div style={{
              flex: 1,
              height: '24px',
              borderRadius: '12px',
              background: 'linear-gradient(to right, #9400d3, #4b0082, #0000cd, #0066ff, #00bfff, #00ced1, #2e8b57, #9acd32, #ffff00, #ffa500, #ff4500, #dc143c, #ffb6c1, #ffffff)',
              boxShadow: '0 2px 8px rgba(0,0,0,0.3)'
            }} />
            <span style={{ fontSize: '0.9rem', color: '#fff', fontWeight: '700', minWidth: '40px', textAlign: 'right' }}>
              110°
            </span>
          </div>
        </div>
      </div>

      <style>{`
        @keyframes spin {
          to { transform: rotate(360deg); }
        }
        @keyframes fadeIn {
          from { opacity: 0; transform: translateY(-10px); }
          to { opacity: 1; transform: translateY(0); }
        }
        .mapboxgl-ctrl-logo {
          display: none !important;
        }
        .mapboxgl-ctrl-attrib {
          display: none !important;
        }
      `}</style>
    </div>
  );
};

export default NDFDRecordsMapbox;
