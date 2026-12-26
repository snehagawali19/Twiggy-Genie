export function FoodArt({ kind = 0, large = false }: { kind?: number; large?: boolean }) {
  const palette = [['#da6b37','#f4c66b','#54824a'],['#bf7453','#d4ad58','#62944c'],['#e8a949','#f0d185','#70904a'],['#b25a38','#e8b44d','#48764a'],['#df8b39','#f4dca0','#617748'],['#d8903c','#ead088','#7f8b48']][kind % 6];
  return <svg className={large ? 'food-art large' : 'food-art'} viewBox="0 0 320 250" fill="none" role="img" aria-label={['Paneer bowl illustration','Fresh vegetable bowl illustration','South Indian meal illustration','Asian bowl illustration','Pizza illustration','Biryani illustration'][kind % 6]}>
    <ellipse cx="161" cy="214" rx="102" ry="15" fill="#253b27" opacity=".12"/>
    <path d="M52 114h216c-6 73-46 105-108 105S58 187 52 114" fill="#f9f5e8"/>
    <path d="M59 135c34 25 166 32 201-1-16 58-46 79-100 79S75 190 59 135" fill="#dedcca"/>
    <ellipse cx="160" cy="116" rx="109" ry="64" fill="#fffdf5"/>
    <ellipse cx="160" cy="115" rx="96" ry="53" fill="#c8b988"/>
    <ellipse cx="160" cy="111" rx="91" ry="47" fill={palette[1]}/>
    {Array.from({length: 26},(_, i) => <path key={`rice-${i}`} d={`M${88 + (i * 31) % 138} ${83 + (i * 13) % 56}l7 2`} stroke="#fff0c0" strokeWidth="4" strokeLinecap="round" transform={`rotate(${i * 17},160,115)`}/>)}
    {[ [100,95], [120,125], [147,85], [164,115], [187,139], [216,110] ].map(([x,y],i) => <g key={i} transform={`rotate(${i * 21 - 25},${x},${y})`}><rect x={x-13} y={y-11} width="27" height="24" rx={kind % 3 === 1 ? 13 : 5} fill={palette[0]}/><path d={`M${x-8} ${y-5}h14`} stroke="#f2b57b" strokeWidth="3" strokeLinecap="round"/><path d={`M${x-8} ${y+4}h11`} stroke="#8e492a" strokeWidth="2" opacity=".5"/></g>)}
    {[ [83,117], [131,75], [189,88], [235,120], [154,144] ].map(([x,y],i) => <g key={`leaf-${i}`} transform={`rotate(${i*63},${x},${y})`}><ellipse cx={x} cy={y} rx="11" ry="17" fill={palette[2]}/><path d={`M${x} ${y+12}v-22`} stroke="#b9ce80" strokeWidth="1.5"/></g>)}
    <circle cx="205" cy="84" r="14" fill="#eee1a0"/><circle cx="205" cy="84" r="11" stroke="#a5a44d" strokeWidth="2"/><path d="M205 74v20m-9-10h18m-15-6 12 12m0-12-12 12" stroke="#c0b96a"/>
    <path d="M110 57c-13-17 12-23 1-39M163 48c-10-15 10-19 2-31M206 55c-12-17 10-21 2-35" stroke="#fffdf3" strokeWidth="5" strokeLinecap="round" opacity=".65"/>
    {large && <><g transform="translate(256 189) rotate(26)"><ellipse rx="16" ry="28" fill="#71864a"/><path d="M0 23v-42" stroke="#e5e3b2" strokeWidth="2"/></g><circle cx="58" cy="187" r="9" fill="#d5854d"/><circle cx="267" cy="61" r="5" fill="#e4b85d"/><path d="m46 59 7 4-4 7" stroke="#71864a" strokeWidth="3"/></>}
  </svg>;
}
