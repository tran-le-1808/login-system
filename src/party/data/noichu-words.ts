/**
 * TỪ GHÉP HAI ÂM TIẾT cho Nối Chữ Bom (tự soạn, không lấy từ bộ từ điển có bản quyền).
 * Mỗi dòng một nhóm cho dễ bổ sung; trùng lặp được lọc khi nạp.
 */
const RAW = `
ăn chơi, ăn uống, ăn mặc, ăn ở, ăn năn, ăn mừng, ăn cơm, ăn sáng, ăn trưa, ăn tối, ăn khách, ăn ý, ăn nói, ăn vặt, ăn trộm, ăn mày, ăn chay, ăn tiền
anh em, anh hùng, anh chị, anh trai, anh tài, anh minh, anh dũng, anh đào
áo dài, áo quần, áo mưa, áo khoác, áo len, áo gối, áo phao, áo cưới
ánh sáng, ánh nắng, ánh mắt, ánh trăng
âm nhạc, âm thanh, âm thầm, âm mưu, âm lịch, âm ấm, âm dương
ấm áp, ấm êm, ấm no, ấm trà, ấm cúng
bà con, bà ngoại, bà nội, bà già, bà chủ, bà đỡ
bạn bè, bạn thân, bạn học, bạn đời, bạn đọc
bàn tay, bàn chân, bàn ghế, bàn học, bàn bạc, bàn cờ, bàn phím, bàn ăn, bàn giao, bàn luận
bánh mì, bánh chưng, bánh xèo, bánh bao, bánh ngọt, bánh xe, bánh kẹo, bánh trôi, bánh cuốn, bánh tét, bánh đa, bánh canh, bánh lái, bánh răng
bao la, bao bì, bao gạo, bao giờ, bao nhiêu, bao vây, bao dung, bao tay
báo chí, báo cáo, báo đáp, báo động, báo hiệu, báo thức, báo giấy, báo tin
bảo vệ, bảo hiểm, bảo tàng, bảo quản, bảo đảm, bảo bối, bảo mật, bảo trì
bát ngát, bát cơm, bát đũa, bát canh
bầu trời, bầu bạn, bầu cử, bầu bí
bé bỏng, bé con, bé nhỏ
bến xe, bến tàu, bến đò, bến cảng, bến nước
bếp lửa, bếp ga, bếp núc, bếp trưởng
biển cả, biển xanh, biển hiệu, biển báo, biển đảo, biển khơi
biết ơn, biết điều, biết bao
bình an, bình yên, bình minh, bình thường, bình hoa, bình nước, bình luận, bình tĩnh, bình dân, bình đẳng, bình chọn
bóng đá, bóng rổ, bóng chuyền, bóng bay, bóng mát, bóng tối, bóng đèn, bóng dáng, bóng bàn
bông hoa, bông lúa, bông tai, bông gòn, bông đùa
bố mẹ, bố cục, bố trí
bốn phương, bốn mùa
buổi sáng, buổi trưa, buổi chiều, buổi tối, buổi học
buồn bã, buồn ngủ, buồn cười, buồn vui, buồn tẻ, buồn rầu
bút chì, bút mực, bút bi, bút danh, bút lông
bữa ăn, bữa cơm, bữa tiệc, bữa sáng
cá voi, cá heo, cá mập, cá chép, cá vàng, cá kho, cá tính, cá nhân, cá cược, cá rô
cà phê, cà chua, cà rốt, cà tím, cà vạt, cà mau
cái bàn, cái ghế, cái nón, cái kéo, cái đẹp
cảm ơn, cảm xúc, cảm giác, cảm động, cảm nhận, cảm tình, cảm hứng, cảm cúm
canh chua, canh cua, canh gác, canh giữ
cánh đồng, cánh cửa, cánh tay, cánh chim, cánh diều, cánh gà, cánh hoa, cánh buồm
cảnh đẹp, cảnh sát, cảnh vật, cảnh báo, cảnh giác, cảnh quan
cao thủ, cao cấp, cao điểm, cao lớn, cao su, cao tốc, cao nguyên, cao ráo, cao quý
câu cá, câu chuyện, câu hỏi, câu đố
cầu vồng, cầu thang, cầu thủ, cầu nguyện, cầu tre, cầu lông, cầu khỉ, cầu mong
cây cối, cây xanh, cây bút, cây cầu, cây đàn, cây nhà, cây lúa, cây số
chạy bộ, chạy nhảy, chạy xe, chạy trốn, chạy đua, chạy chọt
chăm chỉ, chăm sóc, chăm học, chăm lo, chăm chú
chân thành, chân trời, chân dung, chân lý, chân tay, chân thật
chào hỏi, chào mừng, chào đón, chào cờ, chào bán
cháo gà, cháo lòng, cháo trắng
chén bát, chén trà, chén cơm
chị em, chị gái, chị dâu
chiến thắng, chiến sĩ, chiến đấu, chiến lược, chiến trường, chiến binh, chiến công, chiến hữu
chim sẻ, chim én, chim câu, chim chóc, chim ưng
chính xác, chính phủ, chính trực, chính sách, chính thức, chính tả
chơi đùa, chơi vơi, chơi bời
chợ quê, chợ búa, chợ đêm, chợ tết, chợ phiên, chợ nổi
chú ý, chú bé, chú thích, chú tâm, chú rể
chúc mừng, chúc tết, chúc phúc
chuyện trò, chuyện phiếm, chuyện cổ, chuyện tình
chuyến đi, chuyến bay, chuyến xe, chuyến tàu
cỏ cây, cỏ dại, cỏ non, cỏ may
con người, con cái, con mèo, con chó, con gà, con trai, con gái, con đường, con số, con tàu, con sông, con dao, con mắt, con cháu, con thuyền, con heo, con ong, con rối
công an, công việc, công viên, công nhân, công ty, công bằng, công lao, công nghệ, công chúa, công dân, công thức, công trình, công sức, công tác, công cụ
cơm nước, cơm tấm, cơm chiên, cơm nắm, cơm hộp, cơm canh
cờ vua, cờ tướng, cờ đỏ, cờ hoa, cờ bạc
cửa hàng, cửa sổ, cửa biển, cửa nhà, cửa ngõ, cửa khẩu
cười đùa, cười tươi, cười nói, cười mỉm
cuộc sống, cuộc đời, cuộc thi, cuộc vui, cuộc gọi, cuộc họp, cuộc chiến, cuộc đua
da trời, da cam, da diết, da dẻ
dân tộc, dân ca, dân gian, dân số, dân chủ, dân làng, dân cư, dân quân
dạy học, dạy dỗ, dạy bảo
dòng sông, dòng chảy, dòng điện, dòng họ, dòng xe, dòng tin
du lịch, du học, du khách, du dương, du kích
dưa hấu, dưa leo, dưa chuột, dưa hành, dưa muối
đá bóng, đá quý, đá cầu, đá lạnh
đại học, đại dương, đại gia, đại ca, đại diện, đại bàng, đại lý, đại sứ, đại hội
đàn ông, đàn bà, đàn gà, đàn ca, đàn hát, đàn tranh, đàn bầu
đánh giá, đánh bại, đánh nhau, đánh rơi, đánh thức, đánh đàn, đánh cờ, đánh cá
đất nước, đất đai, đất liền, đất trời, đất sét, đất khách
đầu óc, đầu bếp, đầu tiên, đầu tư, đầu gối, đầu năm, đầu hàng, đầu mối
đẹp trai, đẹp đẽ, đẹp lòng, đẹp đôi
đêm khuya, đêm trăng, đêm ngày, đêm đông, đêm hè, đêm qua
đèn lồng, đèn pin, đèn đường, đèn đỏ, đèn xanh, đèn trời
điện thoại, điện ảnh, điện tử, điện máy, điện năng, điện gió, điện lực
đi học, đi làm, đi chơi, đi bộ, đi xa, đi chợ, đi đường, đi câu
đọc sách, đọc báo, đọc truyện, đọc thơ
đồng hồ, đồng bào, đồng ý, đồng đội, đồng lúa, đồng quê, đồng tiền, đồng phục, đồng nghiệp, đồng hành, đồng thời, đồng xu, đồng cỏ
đội bóng, đội trưởng, đội ngũ, đội hình, đội mũ
đôi mắt, đôi tay, đôi giày, đôi bạn, đôi dép, đôi môi
đường phố, đường đi, đường sắt, đường mòn, đường bay, đường cát, đường dài, đường kính, đường thẳng, đường tròn
em bé, em trai, em gái, em út
gà con, gà mái, gà trống, gà rán, gà luộc, gà gáy
gạo nếp, gạo tẻ, gạo lứt
gia đình, gia vị, gia sư, gia tộc, gia súc, gia cầm, gia chủ, gia tăng, gia công
giá trị, giá cả, giá rẻ, giá đỗ, giá sách
gió mùa, gió lạnh, gió bão, gió xuân, gió đông, gió nồm
giờ giấc, giờ học, giờ chơi, giờ làm
giọng nói, giọng hát, giọng ca, giọng điệu
giúp đỡ, giúp sức, giúp việc
hà nội, hà mã, hà tiện
hạnh phúc, hạnh kiểm
hát ca, hát ru, hát hò, hát xẩm, hát chèo
hành lá, hành tây, hành trình, hành động, hành lý, hành khách, hành tinh, hành vi, hành chính
hạt giống, hạt mưa, hạt gạo, hạt điều, hạt tiêu, hạt dẻ, hạt cát
hè phố, hè về
hiền lành, hiền hoà, hiền dịu, hiền tài
hoa hồng, hoa sen, hoa mai, hoa đào, hoa cúc, hoa lan, hoa quả, hoa tay, hoa văn, hoa hậu, hoa tai, hoa giấy, hoa lá
học sinh, học tập, học hành, học bổng, học phí, học kỳ, học trò, học giả, học thuộc, học vấn, học viện
hồ nước, hồ bơi, hồ sơ, hồ gươm, hồ dán
hộp sữa, hộp bút, hộp quà, hộp thư
hội họa, hội chợ, hội nghị, hội thao, hội viên, hội trường, hội ngộ
khách sạn, khách hàng, khách quan, khách mời
không gian, không khí, không quân, không trung
khoa học, khoa học
khỏe mạnh, khỏe khoắn
kỳ thi, kỳ nghỉ, kỳ lạ, kỳ diệu, kỳ quan, kỳ công, kỳ vọng, kỳ lân
kẹo dẻo, kẹo mút, kẹo lạc, kẹo bông
kết quả, kết thúc, kết bạn, kết nối, kết hôn, kết luận, kết đoàn
kiến thức, kiến trúc, kiến nghị, kiến tạo, kiến lửa
lá cờ, lá thư, lá cây, lá chuối, lá sen, lá non, lá bài, lá phổi
làm việc, làm bài, làm quen, làm vườn, làm đẹp, làm ăn, làm giàu, làm chủ, làm nũng
làng quê, làng xóm, làng nghề, làng chài
lạnh lẽo, lạnh lùng, lạnh giá, lạnh buốt
lễ hội, lễ phép, lễ tết, lễ cưới, lễ vật, lễ tân
lịch sử, lịch sự, lịch trình, lịch thi
linh hồn, linh vật, linh hoạt, linh tinh, linh thiêng
lớp học, lớp trưởng, lớp phó
lời nói, lời hứa, lời khen, lời ca, lời chào, lời chúc, lời nhắn
lửa trại, lửa đỏ, lửa than
lúa gạo, lúa mì, lúa non, lúa chín
màu sắc, màu xanh, màu đỏ, màu vàng, màu nước, màu mè
máy bay, máy tính, máy ảnh, máy may, máy giặt, máy lạnh, máy móc, máy cày, máy chủ
mắt kính, mắt xích, mắt bão
mặt trời, mặt trăng, mặt đất, mặt nạ, mặt hàng, mặt tiền, mặt bàn, mặt nước
mẹ con, mẹ hiền, mẹ già
mèo con, mèo mướp, mèo hoang
mì gói, mì quảng, mì xào, mì ống
mùa xuân, mùa hè, mùa thu, mùa đông, mùa mưa, mùa khô, mùa vụ, mùa màng, mùa gặt
mưa rào, mưa phùn, mưa bão, mưa ngâu, mưa đá
mũ len, mũ nồi
năm mới, năm tháng, năm học, năm nay, năm sau
nắng ấm, nắng mai, nắng gắt, nắng chiều, nắng mưa
ngày mai, ngày đêm, ngày tết, ngày xưa, ngày sinh, ngày công, ngày nghỉ, ngày hội, ngày tháng, ngày lễ
nghệ sĩ, nghệ thuật, nghệ nhân, nghệ an
nghỉ ngơi, nghỉ hè, nghỉ học, nghỉ phép, nghỉ hưu
người yêu, người dân, người lớn, người nhà, người bạn, người thân, người mẫu, người máy, người hùng
nhà cửa, nhà văn, nhà thơ, nhà máy, nhà trường, nhà hàng, nhà sách, nhà ga, nhà bếp, nhà nước, nhà báo, nhà nông, nhà sàn, nhà tù, nhà vua, nhà quê
nhạc sĩ, nhạc cụ, nhạc trẻ, nhạc phim, nhạc nền
nhân dân, nhân loại, nhân viên, nhân vật, nhân tài, nhân ái, nhân hậu, nhân gian, nhân dịp, nhân sự, nhân văn, nhân đạo, nhân tạo
nhẹ nhàng, nhẹ nhõm, nhẹ dạ
nhớ nhung, nhớ nhà, nhớ thương, nhớ ơn
núi non, núi rừng, núi lửa, núi đá
nước mắt, nước ngoài, nước mía, nước chanh, nước mắm, nước biển, nước suối, nước non, nước nhà, nước đá, nước hoa, nước sông
ông bà, ông nội, ông ngoại, ông trời, ông già, ông chủ
phố cổ, phố phường, phố xá, phố núi
phòng học, phòng khách, phòng ngủ, phòng tắm, phòng bếp, phòng thủ, phòng bệnh, phòng ban
quà tặng, quà quê, quà vặt, quà tết
quả bóng, quả cam, quả táo, quả chuối, quả đất, quả tim, quả cầu, quả thật, quả nhiên, quả đấm
quê hương, quê nhà, quê mùa, quê ngoại, quê nội
rau muống, rau cải, rau xanh, rau má, rau sống, rau thơm, rau củ
rừng cây, rừng núi, rừng xanh, rừng rậm, rừng tre, rừng thông
sách vở, sách báo, sách truyện
sân bay, sân khấu, sân trường, sân chơi, sân vườn, sân bóng, sân thượng
sao biển, sao chổi, sao băng, sao mai, sao chép
sinh viên, sinh nhật, sinh vật, sinh học, sinh hoạt, sinh động, sinh sống, sinh tồn, sinh lực
sông núi, sông nước, sông hồng, sông suối
sức khỏe, sức mạnh, sức sống, sức lực, sức bền, sức chứa
sữa chua, sữa tươi, sữa bột, sữa đậu
tàu hỏa, tàu thủy, tàu bay, tàu ngầm, tàu điện, tàu lượn
tay chân, tay áo, tay lái, tay nghề, tay trống, tay vợt
tết đến
thành phố, thành công, thành viên, thành tích, thành thật, thành lập, thành quả, thành tựu, thành ngữ, thành trì, thành phần, thành đạt
thầy cô, thầy giáo, thầy thuốc, thầy bói
thể thao, thể dục, thể lực, thể hiện, thể loại, thể chất
thế giới, thế kỷ, thế hệ, thế mạnh, thế chấp
thời gian, thời tiết, thời trang, thời đại, thời điểm, thời cơ, thời thế
thư viện, thư từ, thư ký, thư giãn, thư tình
thương yêu, thương nhớ, thương mại, thương hiệu, thương lượng
tiền bạc, tiền lương, tiền mặt, tiền thưởng, tiền tệ, tiền đạo, tiền vệ
tiếng anh, tiếng việt, tiếng nói, tiếng hát, tiếng cười, tiếng động, tiếng ồn, tiếng tăm
tình yêu, tình bạn, tình cảm, tình thương, tình nghĩa, tình hình, tình cờ, tình nguyện, tình huống
tóc dài, tóc mây, tóc xoăn
trà sữa, trà đá, trà xanh, trà chanh, trà đạo
trái cây, trái tim, trái đất, trái chín, trái bóng
trăng rằm, trăng tròn, trăng non, trăng sao
trẻ em, trẻ con, trẻ trung, trẻ thơ
trò chơi, trò chuyện, trò đùa, trò vui
trời đất, trời xanh, trời mưa, trời nắng, trời ơi
trường học, trường thi, trường làng, trường ca
truyện cổ, truyện tranh, truyện cười, truyện ngắn, truyện dài
tuổi thơ, tuổi trẻ, tuổi tác, tuổi già
văn hóa, văn học, văn minh, văn phòng, văn nghệ, văn bản, văn chương, văn mẫu
vàng bạc, vàng son, vàng óng, vàng ươm
vẽ tranh, vẽ vời
việt nam, việt kiều
vui vẻ, vui chơi, vui mừng, vui tươi, vui tính, vui lòng, vui sướng
vườn hoa, vườn rau, vườn trường, vườn cây, vườn thú
xe đạp, xe máy, xe buýt, xe hơi, xe lửa, xe tăng, xe tải, xe ôm, xe cộ, xe điện, xe khách
xanh lá, xanh lam, xanh biếc, xanh tươi, xanh rì, xanh ngắt, xanh rờn
xinh đẹp, xinh xắn, xinh tươi
yêu thương, yêu đời, yêu nước, yêu quý, yêu cầu, yêu mến, yêu kiều
bài hát, bài học, bài tập, bài thơ, bài văn, bài báo, bài giảng, bài thi
bóng mát, mát mẻ, mát lạnh, mát tay
mẻ cá, mẹo vặt
chuối chiên, chuối xanh, chuối tiêu
xôi gấc, xôi đậu, xôi xéo
đậu phụ, đậu xanh, đậu đen, đậu đỏ, đậu nành
phở bò, phở gà, phở cuốn
bò sữa, bò kho, bò viên, bò tót
heo con, heo đất, heo rừng
chó con, chó mực, chó sói
sói xám, sói con
cam thảo, cam đoan, cam chịu
táo đỏ, táo bạo, táo quân
tim gan, tim đèn
gan dạ, gan lì
dạ dày, dạ hội, dạ quang, dạ khúc
hội an, an toàn, an ninh, an ủi, an khang, an nhàn, an tâm, an vui, an cư
toàn bộ, toàn cầu, toàn diện, toàn quốc, toàn tâm, toàn thắng
bộ đội, bộ phim, bộ trưởng, bộ phận, bộ óc, bộ đồ, bộ lạc
phim ảnh, phim truyện, phim trường
ảnh đẹp, ảnh hưởng, ảnh viện
hưởng thụ, hưởng ứng
ứng dụng, ứng viên, ứng xử, ứng cử
dụng cụ, dụng ý, dụng võ
cụ già, cụ thể, cụ ông, cụ bà
thể lệ, lệ phí, phí phạm
phạm vi, phạm lỗi
vi phạm, vi khuẩn, vi tính, vi diệu

tính toán, tính cách, tính tình, tính năng, tính điểm
toán học, toán hạng
cách mạng, cách xa, cách ly, cách thức, cách điệu
mạng lưới, mạng sống
lưới điện, lưới cá
sống động, sống còn, sống lại, sống mãi
động vật, động cơ, động đất, động viên, động lực, động tác, động não
vật lý, vật chất, vật nuôi, vật liệu, vật dụng, vật lộn
lý do, lý tưởng, lý thuyết, lý lẽ, lý trí
do thám
tưởng tượng, tưởng niệm, tưởng nhớ
tượng đài, tượng gỗ, tượng đá
đài loan, đài các
truyền thống, truyền hình, truyền thuyết, truyền tin, truyền nghề, truyền cảm
thống nhất, thống kê, thống trị
nhất trí, nhất định, nhất quán
trí tuệ, trí nhớ, trí thức, trí óc, trí khôn
tuệ tĩnh
nhớ lại, lại gần, lại sức
gần gũi, gần xa, gần nhà
gũi gắm
xa xôi, xa lạ, xa xăm, xa hoa, xa cách, xa nhà
lạ lùng, lạ lẫm, lạ mắt
mắt mũi, mũi tên, mũi né
tên lửa, tên tuổi, tên gọi, tên riêng
lửa tình, lửa hồng
hồng hào, hồng ngọc, hồng trần, hồng tâm
ngọc trai, ngọc ngà, ngọc bích
trai tráng, trai làng
làng mạc, làng xã
xã hội, xã giao, xã viên
hội tụ, tụ tập, tụ họp
tập thể, tập luyện, tập trung, tập san, tập vở
luyện tập, luyện thi
thi đua, thi cử, thi ca, thi sĩ, thi hành, thi thố
đua xe, đua thuyền, đua ngựa, đua đòi
ngựa ô, ngựa vằn, ngựa gỗ
gỗ quý, gỗ lim
quý giá, quý báu, quý tộc, quý mến, quý khách
giá như, như ý, như vậy
ý kiến, ý chí, ý nghĩa, ý tưởng, ý thức, ý định, ý muốn
chí khí, chí hướng, chí công
khí hậu, khí thế, khí chất, khí cầu
hậu quả, hậu vệ, hậu trường, hậu đậu, hậu duệ
quả cảm, cảm phục
phục vụ, phục hồi, phục kích, phục trang
vụ mùa, vụ án, vụ việc
án mạng
việc làm, làm việc
hướng dẫn, hướng đạo, hướng dương
dẫn đường, dẫn chứng, dẫn đầu
đầu bếp, bếp lửa
dương cầm, dương lịch, dương tính
cầm tay, cầm lái, cầm quyền, cầm cự
lái xe, lái tàu, lái buôn
buôn bán, buôn làng, buôn chuyện
bán hàng, bán buôn, bán kính, bán đảo, bán nguyệt
hàng xóm, hàng hóa, hàng ngày, hàng rào, hàng không, hàng quán, hàng tháng, hàng hiệu
xóm làng, xóm giềng, xóm trọ
giềng mối
mối tình, mối nối
nối tiếp, nối liền, nối đuôi
tiếp tục, tiếp theo, tiếp đón, tiếp sức, tiếp viên, tiếp khách, tiếp xúc
tục ngữ, tục lệ
ngữ văn, ngữ pháp, ngữ âm, ngữ cảnh
pháp luật, pháp sư, pháp lý
luật sư, luật lệ, luật chơi
sư tử, sư phụ, sư đoàn
tử tế, tử vi
tế bào, tế nhị
bào ngư, bào thai
nhị phân
phân biệt, phân loại, phân chia, phân công, phân tích, phân bón, phân số
biệt danh, biệt thự, biệt đội
danh hiệu, danh tiếng, danh sách, danh lam, danh nhân, danh dự
hiệu trưởng, hiệu quả, hiệu ứng, hiệu sách, hiệu lệnh
trưởng thành, trưởng nhóm, trưởng phòng
nhóm bạn, nhóm nhạc, nhóm lửa
lam lũ
lũ lụt, lũ trẻ
dự án, dự báo, dự định, dự đoán, dự thi, dự tính, dự trữ
đoán trước, trước sau, sau này, này nọ
thực phẩm, thực hành, thực tế, thực vật, thực đơn, thực tập, thực lực, thực sự
phẩm chất, phẩm giá
chất lượng, chất liệu, chất béo
lượng tử, lượng mưa
mưa nắng, nắng hạ, hạ cánh, hạ màn, hạ long

long lanh, long trọng, long não
lanh lợi, lanh lảnh
lợi ích, lợi thế, lợi nhuận
ích lợi
trọng tài, trọng lượng, trọng điểm, trọng tâm
tài năng, tài giỏi, tài sản, tài xế, tài chính, tài liệu, tài nguyên, tài khoản, tài trợ
năng lượng, năng lực, năng động, năng khiếu, năng suất
giỏi giang
sản phẩm, sản xuất, sản lượng
xuất sắc, xuất phát, xuất bản, xuất hiện, xuất khẩu, xuất thân
sắc đẹp, sắc màu, sắc sảo, sắc bén
phát triển, phát minh, phát hiện, phát biểu, phát thanh, phát sáng, phát âm, phát huy
triển lãm, triển vọng
minh họa, minh mẫn, minh bạch, minh tinh
tinh thần, tinh tế, tinh khôi, tinh anh, tinh nghịch, tinh dầu, tinh hoa
thần đồng, thần tượng, thần thoại, thần kỳ, thần tiên, thần linh
tiên tiến, tiên phong, tiên nữ, tiên tri
tiến bộ, tiến hành, tiến lên, tiến sĩ, tiến độ
sĩ quan, sĩ tử, sĩ số
số học, số phận, số đông, số lượng, số nhà, số liệu, số một
một mình, mình mẩy
đông vui, đông đúc, đông người, đông y, đông chí
y tá, y học, y tế, y sĩ, y phục
tá điền
học hỏi, hỏi han, hỏi đáp, hỏi thăm
thăm hỏi, thăm quan, thăm nom
quan tâm, quan họ, quan sát, quan trọng, quan hệ, quan điểm, quan niệm, quan lại, quan chức
tâm hồn, tâm trạng, tâm sự, tâm lý, tâm huyết, tâm điểm, tâm tình
hồn nhiên, hồn hậu
nhiên liệu
liệu pháp
sự kiện, sự nghiệp, sự thật, sự việc, sự sống
kiện tướng, kiện toàn
tướng quân, tướng lĩnh
quân đội, quân sự, quân nhân, quân cờ, quân y
nghiệp vụ, nghiệp dư
thật thà, thật lòng
lòng tin
tin tức, tin nhắn, tin tưởng, tin học, tin đồn, tin vui
tức thì, tức giận
giận dữ, giận hờn
hờn dỗi

nhắn tin, tin cậy
cậy nhờ
nhờ vả, nhờ cậy
vả lại
viên chức, viên đạn, viên kẹo, viên gạch, viên thuốc, viên mãn
thức ăn, thức uống, thức khuya, thức dậy, thức tỉnh, thức giấc
ca sĩ, ca dao, ca hát, ca múa, ca khúc, ca trù, ca nô, ca ngợi, ca kịch
lực sĩ, lực lượng, lực học
chủ nhật, chủ nhà, chủ đề, chủ nghĩa, chủ động, chủ quan, chủ tịch, chủ nhiệm, chủ quán
bay bổng, bay nhảy, bay lượn
điểm danh, điểm số, điểm tâm, điểm hẹn, điểm tựa, điểm mười
non sông, non nước, non nớt, non tay
đỏ tươi, đỏ thắm, đỏ rực, đỏ mặt, đỏ lửa
sáng tạo, sáng sớm, sáng sủa, sáng tác, sáng suốt, sáng chế, sáng kiến
nói chuyện, nói dối, nói đùa, nói khéo, nói thật, nói năng
già nua, già dặn, già làng
tươi cười, tươi tắn, tươi sáng, tươi mát, tươi tốt
thơ ca, thơ ấu, thơ mộng, thơ văn
mừng rỡ, mừng tuổi, mừng thầm
dài dòng, dài hạn, dài ngày
nội dung, nội trợ, nội thất, nội trú, nội tâm, nội bộ
bạc hà, bạc tình, bạc màu
đùa giỡn, đùa nghịch, đùa vui
gian hàng, gian nan, gian khổ, gian lận, gian dối, gian bếp
mai mốt, mai sau, mai táng, mai mối
đạo đức, đạo diễn, đạo lý, đạo văn
tối tăm, tối ưu, tối mịt, tối đa, tối thiểu, tối mật
vặt vãnh
ngoại hình, ngoại ngữ, ngoại giao, ngoại thành, ngoại khóa, ngoại lệ, ngoại ô
thân thiện, thân thiết, thân mật, thân hình, thân phận, thân quen, thân cây, thân thể
đời sống, đời thường, đời người
luận văn, luận điểm, luận án
vệ sinh, vệ tinh, vệ binh
cử nhân, cử chỉ, cử tạ, cử tri
ơn nghĩa, ơn huệ
chua ngọt, chua cay, chua chát
thủ đô, thủ công, thủ môn, thủ khoa, thủ lĩnh, thủ tục, thủ thư, thủ quỹ
gái làng, gái quê
cổ tích, cổ điển, cổ động, cổ vũ, cổ phần, cổ kính, cổ áo, cổ tay, cổ truyền, cổ đại
trình bày, trình độ, trình diễn, trình duyệt
tác giả, tác phẩm, tác dụng, tác động, tác phong
tộc người
tranh luận, tranh cãi, tranh tài, tranh vẽ, tranh thủ, tranh giành, tranh đấu
óc chó
hình ảnh, hình dáng, hình học, hình vuông, hình tròn, hình thức, hình nộm
kính lúp, kính râm, kính trọng, kính cận, kính mến
bão tố, bão táp, bão hòa
viện trợ
trung thu, trung tâm, trung học, trung thành, trung thực, trung bình, trung hậu, trung du, trung kiên
mạnh mẽ, mạnh khỏe, mạnh dạn, mạnh tay
nghề nghiệp, nghề nông, nghề biển
tháng giêng, tháng chạp, tháng năm
loại bỏ, loại trừ
hiện đại, hiện tại, hiện thực, hiện trường, hiện vật, hiện tượng
định mệnh, định nghĩa, định hướng, định luật, định cư, định giá
trưa hè, trưa nắng
hùng vĩ, hùng mạnh, hùng hồn, hùng biện, hùng cường
đào tạo, đào hoa, đào tẩu, đào bới
len lỏi, len sợi
gối đầu, gối ôm
cưới hỏi, cưới xin
thanh niên, thanh bình, thanh lịch, thanh toán, thanh tao, thanh xuân, thanh nhạc, thanh long, thanh tra, thanh đạm
đỡ đần, đỡ đầu
ghế đá, ghế gỗ
giao thông, giao lưu, giao tiếp, giao hàng, giao thừa, giao kèo, giao hữu
cuốn sách, cuốn hút, cuốn vở, cuốn theo
dung nham, dung dịch, dung tích, dung nhan
đáp án, đáp số, đáp lễ, đáp ứng
giấy bút, giấy tờ, giấy mời, giấy khen
trì hoãn, trì trệ
ga tàu, ga ra
cả nhà, cả lớp, cả làng, cả đời, cả thể
đảo ngọc, đảo chính, đảo ngược
điều kiện, điều khiển, điều tra, điều hòa, điều lệ, điều trị, điều chỉnh
tĩnh lặng, tĩnh mịch, tĩnh tâm, tĩnh vật
tai nghe, tai nạn, tai họa, tai tiếng
chiều cao, chiều dài, chiều rộng, chiều chuộng, chiều tà
ngủ trưa, ngủ say, ngủ đông, ngủ gật, ngủ nghỉ
tẻ nhạt
mực tím, mực nước, mực in
lông mày, lông mi, lông vũ, lông gà
chép bài, chép phạt
kho báu, kho tàng, kho hàng, kho bạc
xúc xắc, xúc xích, xúc động, xúc phạm, xúc tiến
giác quan, giác ngộ, giác mạc
sát thủ, sát cánh, sát nhập
lớn lao, lớn tuổi, lớn lên, lớn mạnh
nguyên liệu, nguyên tắc, nguyên nhân, nguyên vẹn, nguyên tử, nguyên tố, nguyên đán
nguyện vọng, nguyện ước
tre ngà, tre trúc, tre xanh
đón chào, đón tiếp, đón dâu
thắng cảnh, thắng lợi, thắng cuộc, thắng trận
phúc lợi, phúc hậu, phúc đức
may mắn, may mặc, may vá, may đo
thuyền buồm, thuyền rồng, thuyền trưởng, thuyền nan, thuyền thúng
chiên xù
vua chúa, vua bếp
khẩu trang, khẩu hiệu, khẩu vị, khẩu súng, khẩu phần
gọi điện, gọi tên, gọi món
họp chợ, họp lớp, họp mặt, họp báo
cư dân, cư xử, cư trú
họ hàng, họ tên
kích thước, kích thích, kích hoạt
diện tích, diện mạo, diện kiến
liền kề, liền mạch

cát bụi, cát vàng, cát tường
tròn trịa, tròn xoe
trống đồng, trống trải, trống rỗng, trống trường, trống cơm
tăng cường, tăng tốc, tăng trưởng, tăng giá, tăng ca
trị giá, trị liệu, trị an
xuân hè, xuân sắc, xuân xanh
điệu múa, điệu nhảy, điệu đà
tiêu chuẩn, tiêu biểu, tiêu dùng, tiêu hóa, tiêu đề, tiêu điểm, tiêu xài
sen vàng, sen hồng
họa sĩ, họa tiết, họa mi, họa báo
nghị lực, nghị quyết, nghị sĩ
thao tác, thao trường, thao thức
diệu kỳ
vọng phu
lạc đà, lạc quan, lạc đường, lạc hậu, lạc rang, lạc lối
đoàn kết, đoàn viên, đoàn tàu, đoàn tụ, đoàn thể
tạo hình, tạo dáng, tạo hóa
phép màu, phép thuật, phép cộng, phép nhân, phép trừ, phép chia
hoạt động, hoạt hình, hoạt bát
chín chắn, chín muồi
rào cản, rào chắn
mẫu giáo, mẫu mực, mẫu số, mẫu đơn
chanh dây, chanh leo, chanh muối
suối nước, suối nguồn, suối tóc
vở kịch, vở ghi, vở nháp
tích cực, tích lũy, tích điểm, tích trữ
hệ thống, hệ số
trang phục, trang trí, trang trại, trang sức, trang điểm, trang nghiêm, trang trọng
cơ thể, cơ hội, cơ bắp, cơ bản, cơ quan, cơ khí, cơ sở, cơ cấu
nghĩa vụ, nghĩa trang, nghĩa địa, nghĩa tình
hóa học, hóa đơn, hóa trang, hóa thạch, hóa chất
bản đồ, bản lĩnh, bản thân, bản nhạc, bản tin, bản sắc, bản xứ, bản năng
mến khách, mến yêu
phụ huynh, phụ nữ, phụ kiện, phụ bếp, phụ tùng
não bộ
niệm phật
quán quân, quán xuyến, quán tính, quán ăn
uống nước
mặc cả, mặc định
ở nhà, ở trọ, ở lại
trộm cắp
chay tịnh
dũng cảm, dũng khí, dũng sĩ
quần áo, quần đùi, quần đảo, quần thể, quần chúng, quần vợt

thầm lặng, thầm kín
mưu trí, mưu kế, mưu mẹo
áp lực, áp dụng, áp suất, áp chót
êm đềm, êm ái, êm dịu
no nê, no đủ
bè bạn, bè phái, bè gỗ
phím đàn
ngọt ngào, ngọt bùi
trôi chảy, trôi nổi, trôi qua
la bàn, la hét, la cà
nhiêu khê
vây cá
hiểm nguy, hiểm họa, hiểm trở
mật ong, mật mã, mật khẩu, mật độ, mật thám
yên tâm, yên bình, yên lặng, yên ả, yên ổn, yên tĩnh, yên xe
thường ngày, thường xuyên, thường dân, thường lệ
chọn lựa, chọn lọc
phương tiện, phương hướng, phương pháp, phương án, phương trình, phương đông, phương tây
tiệc tùng, tiệc cưới
voi rừng, voi ma
rốt cuộc
tím than, tím ngắt
nón lá
kéo co, kéo dài, kéo cưa
nhận xét, nhận định, nhận diện, nhận thức, nhận lời
hứng thú, hứng khởi
cua đồng, cua biển
giữ gìn, giữ lời, giữ nhà
diều hâu, diều sáo
buồm gió
cấp cứu, cấp tốc, cấp bậc, cấp ba
su hào, su su, su kem
tốc độ, tốc hành, tốc ký
đố vui, đố kỵ
thang máy, thang điểm, thang âm
khỉ đột, khỉ con
mong muốn, mong đợi, mong chờ, mong manh, mong ước
nhảy dây, nhảy múa, nhảy cao, nhảy xa, nhảy cầu
chỉ huy, chỉ đạo, chỉ dẫn, chỉ số, chỉ tiêu, chỉ trích
lo lắng, lo âu, lo xa, lo toan
trắng tinh, trắng trẻo, trắng xóa, trắng muốt
dâu tây, dâu tằm, dâu rể
đấu trường, đấu tranh, đấu thầu, đấu giá, đấu sĩ
binh sĩ, binh lính, binh đoàn
xác định, xác nhận, xác suất, xác thực
phủ định, phủ sóng
trực tiếp, trực tuyến, trực ban, trực giác
nổi tiếng, nổi bật, nổi loạn, nổi giận
thích thú, thích nghi, thích hợp
tiếng vang, vang dội, vang xa
dội nước
gạch đá, gạch ngói
ngói đỏ
tôm hùm, tôm khô, tôm rang
hùm beo
gói quà, gói hàng, gói xôi, gói bánh

hàng tuần
tuần lễ, tuần tra, tuần trăng
gió trăng
`;

/** Danh sách từ (chữ thường, NFC, đúng 2 âm tiết, không trùng) */
export const NOICHU_WORDS: string[] = [
  ...new Set(
    RAW.split(/[,\n]/)
      .map((w) => w.normalize('NFC').toLowerCase().replace(/\s+/g, ' ').trim())
      .filter((w) => w.split(' ').length === 2),
  ),
];
