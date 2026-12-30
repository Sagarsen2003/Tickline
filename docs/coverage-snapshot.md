# Tickline open directory snapshot

Directory sync at 2026-12-30T12:24:21.561Z. The running service provides current figures under /api/v1/coverage.

* 44,937 active issuer records across 64,048 listings and 55 of 57 configured exchanges
* Missing listings for BIVA, ADX. Every covered venue can have omissions, stale symbols or unlinked issuers.
* 580 NSE SME series identified. BSE SME flags unavailable.
* 1,948 primary quotes and 1,881 issuers eligible for INR cap calculations at capture time. TWSE and TPEx daily closes only.
* 220 domain and image checks passed, 44,717 missing company logos, 0.49% company logo coverage
* 17 images for 5,765 brand and organization records. Initials appear for unresolved domains. Provider images are not endorsements.

## Exchange coverage

Company counts include an issuer once per venue. A cross-listed company can appear on several exchanges. See [sources and limitations](COVERAGE.md).

| Exchange | Market | MIC | Companies | Listings | Quote coverage |
| --- | --- | --- | ---: | ---: | --- |
| NSE | India | XNSE | 3,277 | 3,283 | Metadata only |
| BSE | India | XBOM | 5,443 | 5,529 | Metadata only |
| TSE | Japan | XTKS | 3,770 | 3,771 | Metadata only |
| SSE | China | XSHG | 2,025 | 2,054 | Metadata only |
| SZSE | China | XSHE | 2,510 | 2,539 | Metadata only |
| BSE-CN | China | XBEI | 1 | 1 | Metadata only |
| HKEX | Hong Kong | XHKG | 2,783 | 2,790 | Metadata only |
| KRX | South Korea | XKRX | 812 | 917 | Metadata only |
| KOSDAQ | South Korea | XKOS | 1,780 | 1,782 | Metadata only |
| TWSE | Taiwan | XTAI | 1,102 | 1,102 | End of day |
| TPEx | Taiwan | ROCO | 906 | 906 | End of day |
| SGX | Singapore | XSES | 489 | 492 | Metadata only |
| IDX | Indonesia | XIDX | 809 | 809 | Metadata only |
| Bursa | Malaysia | XKLS | 854 | 854 | Metadata only |
| SET | Thailand | XBKK | 939 | 1,447 | Metadata only |
| PSE | Philippines | XPHS | 28 | 28 | Metadata only |
| HOSE | Vietnam | XSTC | 3 | 3 | Metadata only |
| HNX | Vietnam | HSTC | 299 | 299 | Metadata only |
| NASDAQ | United States | XNAS | 3,410 | 3,752 | Metadata only |
| NYSE | United States | XNYS | 2,363 | 2,551 | Metadata only |
| NYSE-American | United States | XASE | 276 | 285 | Metadata only |
| TSX | Canada | XTSE | 1,093 | 1,173 | Metadata only |
| TSXV | Canada | XTSX | 1,478 | 1,482 | Metadata only |
| BMV | Mexico | XMEX | 934 | 949 | Metadata only |
| BIVA | Mexico | BIVA | 0 | 0 | Unsupported |
| LSE | United Kingdom | XLON | 3,321 | 3,372 | Metadata only |
| Xetra | Germany | XETR | 1,721 | 1,741 | Metadata only |
| Frankfurt | Germany | XFRA | 8,473 | 8,970 | Metadata only |
| Euronext | France | XPAR | 705 | 714 | Metadata only |
| Euronext-AMS | Netherlands | XAMS | 115 | 119 | Metadata only |
| Euronext-BRU | Belgium | XBRU | 129 | 129 | Metadata only |
| Euronext-LIS | Portugal | XLIS | 48 | 48 | Metadata only |
| Euronext-DUB | Ireland | XDUB | 24 | 24 | Metadata only |
| Euronext-MIL | Italy | XMIL | 451 | 455 | Metadata only |
| Euronext-OSL | Norway | XOSL | 307 | 375 | Metadata only |
| SIX | Switzerland | XSWX | 668 | 682 | Metadata only |
| BME | Spain | XMAD | 216 | 220 | Metadata only |
| Nasdaq-STO | Sweden | XSTO | 706 | 756 | Metadata only |
| Nasdaq-CPH | Denmark | XCSE | 141 | 147 | Metadata only |
| Nasdaq-HEL | Finland | XHEL | 190 | 197 | Metadata only |
| WSE | Poland | XWAR | 381 | 381 | Metadata only |
| VIE | Austria | XWBO | 729 | 740 | Metadata only |
| BIST | Turkey | XIST | 467 | 471 | Metadata only |
| ASX | Australia | XASX | 1,829 | 1,840 | Metadata only |
| NZX | New Zealand | XNZE | 116 | 117 | Metadata only |
| Tadawul | Saudi Arabia | XSAU | 390 | 390 | Metadata only |
| ADX | UAE | XADS | 0 | 0 | Unsupported |
| DFM | UAE | XDFM | 22 | 22 | Metadata only |
| QSE | Qatar | DSMD | 69 | 69 | Metadata only |
| TASE | Israel | XTAE | 578 | 595 | Metadata only |
| B3 | Brazil | BVMF | 1,188 | 1,281 | Metadata only |
| BYMA | Argentina | XBUE | 265 | 380 | Metadata only |
| Santiago | Chile | XSGO | 453 | 488 | Metadata only |
| JSE | South Africa | XJSE | 261 | 277 | Metadata only |
| EGX | Egypt | XCAI | 240 | 240 | Metadata only |
| NGX | Nigeria | XNSA | 4 | 4 | Metadata only |
| NSE-KE | Kenya | XNAI | 6 | 6 | Metadata only |

## Issuer country or territory

| Country or territory | Companies |
| --- | ---: |
| India | 6,198 |
| China | 5,946 |
| United States | 4,906 |
| Japan | 3,814 |
| South Korea | 2,584 |
| Canada | 2,273 |
| Taiwan | 1,953 |
| Australia | 1,737 |
| Unknown | 1,623 |
| Hong Kong | 1,511 |
| United Kingdom | 1,144 |
| Thailand | 844 |
| Indonesia | 812 |
| Malaysia | 692 |
| Sweden | 671 |
| Israel | 660 |
| France | 620 |
| Germany | 579 |
| Brazil | 578 |
| Singapore | 574 |
| Turkey | 467 |
| Saudi Arabia | 388 |
| Chile | 374 |
| Poland | 354 |
| Italy | 328 |
| Vietnam | 315 |
| Switzerland | 250 |
| Norway | 236 |
| Egypt | 233 |
| South Africa | 214 |
| Spain | 207 |
| Finland | 166 |
| Denmark | 156 |
| Belgium | 131 |
| Mexico | 130 |
| Netherlands | 126 |
| New Zealand | 116 |
| Cayman Islands | 100 |
| Ireland | 79 |
| Austria | 73 |
| Bermuda | 68 |
| Argentina | 68 |
| Qatar | 66 |
| Luxembourg | 60 |
| Greece | 50 |
| Portugal | 41 |
| United Arab Emirates | 36 |
| Guernsey | 34 |
| Jersey | 33 |
| Philippines | 31 |
| Cyprus | 26 |
| Russia | 26 |
| British Virgin Islands | 24 |
| Hungary | 17 |
| Macau | 17 |
| Isle of Man | 15 |
| Estonia | 12 |
| Ukraine | 9 |
| Malta | 8 |
| Peru | 8 |
| Colombia | 8 |
| Monaco | 7 |
| Mauritius | 7 |
| Lithuania | 7 |
| Nigeria | 7 |
| Kenya | 6 |
| Uruguay | 6 |
| Czech Republic | 6 |
| Iceland | 5 |
| Papua New Guinea | 5 |
| Bulgaria | 5 |
| Kazakhstan | 5 |
| Romania | 4 |
| Panama | 3 |
| Slovenia | 3 |
| Gibraltar | 3 |
| Liechtenstein | 3 |
| Latvia | 3 |
| Bahamas | 3 |
| Zambia | 2 |
| Puerto Rico | 2 |
| Curaçao | 2 |
| Mongolia | 2 |
| Cambodia | 2 |
| Georgia | 1 |
| Anguilla | 1 |
| Botswana | 1 |
| Morocco | 1 |
| Faroe Islands | 1 |
| Gabon | 1 |
| French Guiana | 1 |
| Jordan | 1 |
| Greenland | 1 |
| Azerbaijan | 1 |
| Costa Rica | 1 |
| Macedonia | 1 |
| Liberia | 1 |
| Ivory Coast | 1 |
| Bangladesh | 1 |
| Senegal | 1 |
| Marshall Islands | 1 |
| Slovakia | 1 |
| Bahrain | 1 |
| Barbados | 1 |
